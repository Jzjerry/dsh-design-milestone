import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { apply } from '../src/host/index.js';
import { makeRepo } from './helpers.js';

/** Minimal stand-in for the Host subprocess service: real Git, plain spawn. */
function subprocessShim() {
  return {
    async resolveExecutable(name) {
      return name;
    },
    spawn({ argv, cwd }) {
      const [command, ...args] = argv;
      let stdout = '';
      let stderr = '';
      const done = new Promise((resolve) => {
        execFile(command, args, { cwd, maxBuffer: 8 * 1024 * 1024, encoding: 'utf8' }, (error, out, err) => {
          stdout = out ?? '';
          stderr = err ?? '';
          resolve({ exitCode: error ? (typeof error.code === 'number' ? error.code : 1) : 0 });
        });
      });
      const stream = (read) => ({ readFrom: () => ({ text: read() }) });
      return {
        done,
        collected: { stdout: stream(() => stdout), stderr: stream(() => stderr) },
        terminate() {},
      };
    },
  };
}

/** Poll for a file the un-awaited initialisation creates. */
async function waitForFile(file, timeoutMs = 5000) {
  const started = Date.now();
  for (;;) {
    try {
      await fs.stat(file);
      return;
    } catch (error) {
      if (Date.now() - started > timeoutMs) throw error;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }
}

function mockContext(repoRoot, options = {}) {
  const registered = [];
  const toolDefs = new Map();
  const effects = [];
  const handlers = new Map();
  const injections = [];
  let guard;
  let promptSection;
  const ctx = {
    subprocess: subprocessShim(),
    logger: { info() {}, warn() {} },
    tools: {
      register(definition) {
        registered.push(definition.name);
        toolDefs.set(definition.name, definition);
        return () => {};
      },
      guard(callback) {
        guard = callback;
        return () => {};
      },
    },
    get(name) {
      if (name === 'workingDirectory') return { ensure: async () => repoRoot };
      if (name === 'systemPrompt') return { section: (spec) => { promptSection = spec; return () => {}; } };
      if (name in options) return options[name];
      return undefined;
    },
    effect(callback) {
      effects.push(callback());
      return () => {};
    },
    inject(keys, mount) {
      injections.push({ keys, mount });
    },
    on(name, handler) {
      handlers.set(name, handler);
      return () => {};
    },
  };
  return { ctx, registered, toolDefs, handlers, injections, getGuard: () => guard, getPromptSection: () => promptSection, options };
}

test('the registered DSH guard returns undefined for allowed and agent-less calls', async () => {
  const repo = await makeRepo();
  const { ctx, registered, getGuard } = mockContext(repo.root);
  const service = apply(ctx, {});
  assert.deepEqual(registered, [
    'milestone_init_project',
    'milestone_relock_baseline',
    'milestone_stage_metrics',
    'milestone_run_eval',
    'milestone_annotate',
    'milestone_query_and_branch',
  ]);

  service.cacheMatcher(
    { id: 'session_test' },
    repo.root,
    { eval_pipeline: { protected_files: ['scripts/milestone/eval.mjs'] } },
  );
  const guard = getGuard();
  assert.equal(typeof guard, 'function');
  assert.equal(guard({ agent: undefined, name: 'read', arguments: {} }), undefined);
  assert.equal(
    guard({ agent: { id: 'session_test' }, name: 'read', arguments: { file_path: 'scripts/milestone/eval.mjs' } }),
    undefined,
  );
  assert.equal(
    guard({ agent: { id: 'session_test' }, name: 'write', arguments: { path: 'src/main.c' } }),
    undefined,
  );
  const denied = guard({ agent: { id: 'session_test' }, name: 'write', arguments: { path: 'scripts/milestone/eval.mjs' } });
  assert.equal(typeof denied, 'string');
  assert.match(denied, /protected baseline file/);
});

test('Milestone permits direct reporting without treating local numbers as recorded results', () => {
  const { ctx, getPromptSection, getGuard } = mockContext('/');
  const service = apply(ctx, { autoInit: false });
  const agent = { id: 'reporting' };
  service.cacheMatcher(agent, '/', { eval_pipeline: { protected_files: ['tests/**'] } });
  const prompt = getPromptSection().text({ agent });
  assert.match(prompt, /Report data directly.*without starting or waiting for Milestone/);
  assert.match(prompt, /Only attribute values to Milestone when backed by its records/);
  assert.doesNotMatch(prompt, /Do not report metric numbers/i);
  assert.equal(getGuard()({ agent, name: 'progress_update', arguments: { message: 'Local tests: 9/10 passed' } }), undefined);
});

test('panel routes mount when Connection appears and clean up when it goes away', async () => {
  const repo = await makeRepo();
  const { ctx, injections } = mockContext(repo.root);
  apply(ctx, { autoInit: false });
  const [{ keys, mount }] = injections;
  assert.deepEqual(keys, ['connection', 'agents']);
  const routes = new Map();
  const disposers = [];
  const agents = new Map([['fixture', { id: 'fixture' }]]);
  const connection = { fetch: { register(route) {
    routes.set(route.path, route);
    return () => routes.delete(route.path);
  } } };
  mount({ get: key => ({ agents, connection })[key], effect: setup => disposers.push(setup()) });
  const snapshot = routes.get('/api/milestone/snapshot');
  const response = await snapshot.fetch(new Request('http://localhost/api/milestone/snapshot?sessionId=fixture'));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).initialized, false);
  for (const dispose of disposers) dispose();
  assert.equal(routes.size, 0);
});

test('a new Agent in an uninitialised repository receives the default metrics', async () => {
  const repo = await makeRepo();
  const { ctx, handlers } = mockContext(repo.root);
  apply(ctx, { autoInitPreset: 'code_stats' });
  const handler = handlers.get('agent/created');
  assert.equal(typeof handler, 'function');

  handler({ agent: { id: 'session_new' } });
  // Auto-initialisation is deliberately not awaited on the agent-created path.
  await waitForFile(path.join(repo.root, '.dsh/milestone/schema.json'));

  const schema = JSON.parse(await fs.readFile(path.join(repo.root, '.dsh/milestone/schema.json'), 'utf8'));
  assert.equal(schema.preset, 'code_stats');
  assert.deepEqual(schema.eval_pipeline.protected_files, ['scripts/milestone/eval.mjs']);
  assert.ok(Object.hasOwn(schema.raw_metrics, 'total_loc'));
  assert.ok(await fs.stat(path.join(repo.root, 'scripts/milestone/eval.mjs')));
});

test('automatic initialisation never overwrites an existing evaluation script', async () => {
  const repo = await makeRepo({ 'scripts/milestone/eval.mjs': '#!/usr/bin/env node\nprocess.exit(0);\n' });
  const { ctx, handlers } = mockContext(repo.root);
  apply(ctx, {});
  handlers.get('agent/created')({ agent: { id: 'session_keep' } });
  await waitForFile(path.join(repo.root, '.dsh/milestone/schema.json'));

  const script = await fs.readFile(path.join(repo.root, 'scripts/milestone/eval.mjs'), 'utf8');
  assert.match(script, /process\.exit\(0\)/);
  assert.ok(await fs.stat(path.join(repo.root, '.dsh/milestone/schema.json')));
});

test('host governance approval integrates with DSH userQuestions and approval services, and skips non-Git prompts', async () => {
  const repo = await makeRepo();
  let answerOption = 'Reject';
  const asked = [];
  const { ctx, toolDefs, getPromptSection } = mockContext(repo.root, {
    userQuestions: {
      async ask(request) {
        asked.push(request);
        return { answers: [{ id: request.questions[0].id, selected: [answerOption] }] };
      },
    },
  });
  const service = apply(ctx, { autoInitOnAgentCreate: false });
  assert.ok(getPromptSection().text({ agent: { id: 'git_agent' } }).includes('Milestone'));

  const agent = { id: 'gov_agent' };
  const init = await service.initProject({ preset: 'code_stats' }, { agent });
  await repo.git('add', '-A');
  await repo.git('commit', '-m', 'add eval');
  await service.runEval({ hypothesis: 'baseline' }, { agent, sessionId: agent.id });

  const stageTool = toolDefs.get('milestone_stage_metrics');
  await assert.rejects(
    () => stageTool.execute(
      {
        expected_baseline_id: init.baseline_id,
        reason: 'Change existing objective direction',
        raw_metrics: { total_loc: { goal: 'maximize' } },
      },
      { agent, callId: 'call_q1' },
    ),
    /APPROVAL_REQUIRED/,
  );
  assert.equal(asked.length, 1);
  assert.equal(asked[0].questions[0].intent.kind, 'approval');
  // DSH accepts an approval intent only as a plain blocking ask: sending `wait`
  // makes ask() reject the request with BAD_INTENT before any UI sees it.
  assert.equal(asked[0].wait, undefined);
  assert.equal(asked[0].questions.length, 1);
  const [question] = asked[0].questions;
  assert.deepEqual(
    question.options.map((option) => option.label),
    [question.intent.approve, question.intent.reject],
  );
  assert.ok(question.detail.length > 0);

  answerOption = 'Approve';
  const approved = await stageTool.execute(
    {
      expected_baseline_id: init.baseline_id,
      reason: 'Change existing objective direction with user approval',
      raw_metrics: { total_loc: { goal: 'maximize' } },
    },
    { agent, callId: 'call_q2' },
  );
  assert.equal(approved.approval, 'user-approved');

  // Non-Git directory marks agent so systemPrompt.section returns null until disposed.
  const nonGitDir = await fs.mkdtemp('/tmp/milestone-nongit-');
  try {
    const nonGit = mockContext(nonGitDir, {});
    apply(nonGit.ctx, {});
    const nonGitAgent = { id: 'non_git_session' };
    nonGit.handlers.get('agent/created')({ agent: nonGitAgent });
    await new Promise((resolve) => setTimeout(resolve, 120));
    assert.equal(nonGit.getPromptSection().text({ agent: nonGitAgent }), '');
    nonGit.handlers.get('agent/disposed')({ agent: nonGitAgent });
    assert.ok(nonGit.getPromptSection().text({ agent: nonGitAgent }).includes('Milestone'));
  } finally {
    await fs.rm(nonGitDir, { recursive: true, force: true });
  }
});

test('an approval policy of never approves a rule change without prompting the human', async () => {
  const repo = await makeRepo();
  const asked = [];
  const policies = [];
  const { ctx, toolDefs } = mockContext(repo.root, {
    userQuestions: {
      async ask(request) {
        asked.push(request);
        return { answers: [] };
      },
    },
    approval: {
      effectivePolicy(session) {
        policies.push(session);
        return 'never';
      },
    },
  });
  const service = apply(ctx, { autoInitOnAgentCreate: false });
  const agent = { id: 'never_agent', session: { id: 'never_session' } };
  const init = await service.initProject({ preset: 'code_stats' }, { agent });
  await repo.git('add', '-A');
  await repo.git('commit', '-m', 'add eval');
  await service.runEval({ hypothesis: 'baseline' }, { agent, sessionId: agent.id });

  const stageTool = toolDefs.get('milestone_stage_metrics');
  const staged = await stageTool.execute(
    {
      expected_baseline_id: init.baseline_id,
      reason: 'Change an existing objective direction',
      raw_metrics: { total_loc: { goal: 'maximize' } },
    },
    { agent, callId: 'call_never' },
  );
  assert.equal(asked.length, 0);
  assert.equal(policies.length, 1);
  assert.strictEqual(policies[0], agent.session);
  // `never` means the Session opted out of prompts: the gate records that as an
  // autonomous approval instead of blocking on a card nobody can answer.
  assert.equal(staged.approval, 'policy-never');
  assert.equal(staged.governance.approval, 'policy-never');
});
