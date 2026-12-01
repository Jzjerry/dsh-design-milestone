import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';
import { registerPanelRoute } from '../src/host/panel.js';
import { MilestoneService } from '../src/host/service.js';
import { createToolDefinitions } from '../src/host/tools.js';
import { emptyScope, fetchSnapshot, snapshotFailure } from '../src/shared/snapshot-transport.js';
import { makeRepo } from './helpers.js';

const alice = { id: 'alice +& #1' }, bob = { id: 'bob-private' }, empty = { id: 'empty' };
function connect(service) {
  const routes = new Map();
  const agents = new Map([alice, bob, empty].map(agent => [agent.id, agent]));
  const ctx = { get: key => key === 'agents' ? agents : { fetch: { register: r => { routes.set(r.path, r); } } } };
  registerPanelRoute({ ctx, service });
  return (url, init) => {
    const request = new Request(new URL(url, 'https://test.example/'), init);
    return routes.get(new URL(request.url).pathname).fetch(request);
  };
}

test('tool writes and panel transport read the same session through the Connection route', async () => {
  const repo = await makeRepo();
  let timelineReads = 0;
  const service = new MilestoneService({ fs, exec: repo.exec, resolveWorkingDirectory: async () => repo.root,
    telemetry: async ({ sessionId }) => ({ turns: sessionId === alice.id ? 4 : 30, steps: sessionId === alice.id ? 9 : 50, tokens: 80, elapsed_ms: 200 }),
    sessionEvents: async () => { timelineReads++; return null; } });
  const request = connect(service);
  const snapshot = (agent, scope) => fetchSnapshot(agent.id, scope, undefined, request);
  await service.initProject({ preset: 'code_stats' }, { agent: alice });
  await repo.git('add', '-A');
  assert.equal((await repo.git('commit', '-m', 'track fixture evaluator')).code, 0);
  const tool = createToolDefinitions(service, { version: 'test' }).find(t => t.name === 'milestone_run_eval');
  const run = agent => tool.execute({ hypothesis: `measurement by ${agent.id}`, wait: true }, { agent });
  const a = (await run(alice)).record;
  await repo.write('dirty.js', 'const x = 1;\n');
  const b = (await run(bob)).record;
  assert.equal(a.session_id, alice.id);
  assert.equal(b.session_id, bob.id);
  assert.equal(b.trust_level, 'TAINTED');
  const { journal } = await service.context(alice);
  for (const agent of [alice, bob]) await journal.append('run.started', { run_id: `active-${agent.id}`, session_id: agent.id });
  await journal.append('run.started', { run_id: 'unknown-owner' });

  const repoData = await snapshot(alice, 'repo');
  assert.deepEqual(repoData.records.map(r => r.session_id), [alice.id, bob.id]);
  assert.equal(repoData.records.at(-1).cumulative_telemetry.turns, 34);
  assert.deepEqual(repoData.records.map(r => r.telemetry.steps), [9, 50]);
  assert.deepEqual(repoData.records.map(r => r.cumulative_telemetry.steps), [9, 59]);
  assert.deepEqual(repoData.excluded.map(x => x.record_id), [b.record_id]);
  assert.equal(repoData.active_runs.length, 3);
  for (const [agent, other] of [[alice, bob], [bob, alice]]) {
    const data = await snapshot(agent, 'session');
    assert.equal(data.scope, 'session');
    assert.deepEqual(data.records.map(r => r.session_id), [agent.id]);
    assert.deepEqual(data.sessions.map(s => s.id), [agent.id]);
    assert.deepEqual(data.active_runs.map(r => r.run_id), [`active-${agent.id}`]);
    assert.deepEqual(data.frontier, agent === alice ? [a.record_id] : []);
    assert.deepEqual(data.excluded.map(x => x.record_id), agent === bob ? [b.record_id] : []);
    assert.equal(data.records[0].cumulative_telemetry.turns, agent === alice ? 4 : 30);
    assert.ok(!JSON.stringify(data).includes(other.id));
    assert.ok(!JSON.stringify(data).includes(agent === alice ? b.record_id : a.record_id));
  }
  const none = await snapshot(empty, 'session');
  for (const field of ['records', 'sessions', 'frontier', 'excluded', 'active_runs']) assert.deepEqual(none[field], []);
  const legacyClient = await (await request(`api/milestone/snapshot?sessionId=${encodeURIComponent(alice.id)}`)).json();
  assert.deepEqual(legacyClient.records.map(r => r.session_id), [alice.id]);
  assert.equal((await request(`api/milestone/snapshot?sessionId=empty&scope=invalid`)).status, 400);

  // More than the 60-record display window: an early, now invisible session still
  // contributes to repo totals, but not to Bob's; Alice remains visible in her own scope.
  const { index, git, schema } = await service.projectState(alice);
  const template = index.records.get(b.record_id);
  for (let i = 0; i < 62; i++) index.records.set(`extra${i}`, { ...template, record_id: `extra${i}` });
  service.projectState = async () => ({ index, git, schema });
  const bounded = await snapshot(bob, 'repo');
  assert.equal(bounded.records.length, 60);
  assert.equal(bounded.records[0].cumulative_telemetry.turns, 34);
  assert.equal((await snapshot(bob, 'session')).records[0].cumulative_telemetry.turns, 30);
  assert.deepEqual((await snapshot(alice, 'session')).records.map(r => r.record_id), [a.record_id]);
  assert.equal(timelineReads, 0, 'complete embedded telemetry does not read any timelines');
});

test('legacy repo totals are marked partial only when the history can have been truncated', async () => {
  for (const [count, embedded, expected] of [[59, false, false], [60, false, true], [60, true, false]]) {
    const records = Array.from({ length: count }, () => embedded ? { cumulative_telemetry: {} } : {});
    const data = await fetchSnapshot(alice.id, 'repo', undefined, () => Response.json({ initialized: true, records }));
    assert.equal(Boolean(data.partial_scope), expected);
  }
});

test('temporary switch failure keeps only a safe shell; permanent and cross-session failures keep none', async () => {
  const repo = { key: 'repo-key', sessionId: alice.id, data: { initialized: true, project: 'project',
    records: [{ record_id: 'foreign' }], sessions: [{ id: bob.id }], active_runs: [{run_id:'other-run'}] } };
  const failed = async (request, prev, key, id) => {
    const error = await fetchSnapshot(id, 'session', undefined, request).then(() => assert.fail('expected error'), e => e);
    return snapshotFailure(prev, key, id, 'session', error);
  };
  const retry = () => Response.json({error: { code: 'INTERNAL' }}, { status: 500 });
  const shell = await failed(retry, repo, 'session-key', alice.id);
  assert.equal(shell.failure.i18nKey, 'error.request');
  assert.equal(shell.data.project, 'project');
  assert.equal(shell.data.scope, 'session');
  assert.deepEqual(shell.data.records, []);
  assert.ok(!shell.stale && !shell.error);
  assert.doesNotMatch(JSON.stringify(shell), /foreign|bob-private|other-run/);
  assert.deepEqual(await failed(retry, shell, 'session-key', alice.id), shell);
  assert.equal((await failed(retry, repo, 'repo-key', alice.id)).stale, true);
  assert.equal((await failed(() => Promise.reject(new TypeError('offline')), repo, 'session-key', alice.id)).failure.i18nKey, 'error.server');
  for (const [request, previous, id] of [[retry, null, alice.id], [retry, repo, bob.id],
    [() => new Response(null, { status: 403 }), repo, alice.id], [() => new Response(null, { status: 400 }), repo, alice.id]]) {
    const hard = await failed(request, previous, 'session-key', id);
    assert.ok(hard.error && !hard.data && !hard.stale);
  }
  for (const code of ['NOT_GIT_REPO', 'SESSION_UNAVAILABLE']) {
    const data = await fetchSnapshot(alice.id, 'session', undefined, () => Response.json({ error: { code } }, { status: 500 }));
    assert.deepEqual(data, { error: { code } });
  }
});

test('legacy repository response cannot populate a session archive or its metadata with foreign work', async () => {
  const row = (owner, id, value) => ({ record_id: id, session_id: owner, trust_level: 'VERIFIED', constraints_passed: true,
    values: { loc: value }, telemetry: { turns: value }, cumulative_telemetry: { turns: 999 } });
  const repo = { initialized: true, scope: 'repo', objectives: [{ metric: 'loc', goal: 'minimize' }],
    records: [row(bob.id, 'foreign', 1), row(alice.id, 'mine', 5), row(null, 'unknown', 3)],
    frontier: ['foreign'], sessions: [{ id: bob.id }], excluded: [{ record_id: 'foreign' }],
    active_runs: [{ run_id: 'no-owner' }, { run_id: 'other-run', session_id: bob.id }, { run_id: 'my-run', session_id: alice.id }] };
  const data = await fetchSnapshot(alice.id, 'session', undefined, async url => {
    const params = new URL(url, 'https://fixture.example').searchParams;
    assert.equal(params.get('sessionId'), alice.id);
    assert.equal(params.get('scope'), 'session');
    return Response.json(repo);
  });
  assert.equal(data.partial_scope, true);
  assert.deepEqual(data.records.map(r => r.record_id), ['mine']);
  assert.deepEqual(data.frontier, ['mine']);
  assert.equal(data.records[0].cumulative_telemetry.turns, 5);
  assert.deepEqual(data.excluded, []);
  assert.deepEqual(data.active_runs.map(r => r.run_id), ['my-run']);
  const transitional = emptyScope(repo, 'session');
  for (const projected of [data, transitional]) assert.doesNotMatch(JSON.stringify(projected), /foreign|bob-private|other-run|unknown|no-owner|999/);
});
