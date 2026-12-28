import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { MilestoneService } from '../src/host/service.js';
import { createToolDefinitions } from '../src/host/tools.js';
import { makeExec, makeRepo, silentLogger } from './helpers.js';

const AGENT = { id: 'session_test' };

async function setup() {
  const repo = await makeRepo();
  const service = new MilestoneService({
    fs,
    exec: makeExec(),
    config: { milestoneDir: '.dsh/milestone' },
    logger: silentLogger,
    resolveWorkingDirectory: async () => repo.root,
  });
  return { repo, service };
}

async function initWithTemplate(repo, service) {
  const result = await service.initProject({ preset: 'code_stats' }, { agent: AGENT });
  await repo.git('add', '-A');
  await repo.git('commit', '-m', 'add milestone eval script');
  return result;
}

test('initialises a project, locks a baseline and refuses a second init', async () => {
  const { repo, service } = await setup();
  const initialized = await initWithTemplate(repo, service);
  assert.equal(initialized.preset, 'code_stats');
  assert.match(initialized.baseline_id, /^bl_/);
  assert.ok(initialized.metrics.some((metric) => metric.name === 'test_pass_rate'));

  const schema = JSON.parse(await fs.readFile(path.join(repo.root, '.dsh/milestone/schema.json'), 'utf8'));
  assert.equal(schema.schema_version, 1);

  const exclude = await fs.readFile(path.join(repo.root, '.git/info/exclude'), 'utf8');
  assert.match(exclude, /\.dsh\/milestone\//);

  await assert.rejects(
    () => service.initProject({ preset: 'code_stats' }, { agent: AGENT }),
    (error) => error.code === 'ALREADY_INITIALIZED',
  );
});

test('backfill fills missing steps at capture time without overwriting saved telemetry', async () => {
  const { service } = await setup();
  const legacy = {
    committed_at: '2026-01-01T00:00:01Z',
    telemetry: { turns: 8, tokens: 90, token_source: 'session', captured_at: '2026-01-01T00:00:02Z' },
  };
  const timeline = [1, 2, 3].map(i => ({ at: Date.parse(legacy.committed_at) + (i - 1) * 1000,
    turns: 1, steps: i, tokens: 10, elapsed_ms: i * 1000 }));
  assert.strictEqual(service.withSessionTelemetry(legacy, null), legacy);
  assert.deepEqual(service.withSessionTelemetry(legacy, timeline).telemetry, { ...legacy.telemetry, steps: 2, elapsed_ms: 2000 });
  assert.equal(service.withSessionTelemetry({ committed_at: legacy.committed_at }, timeline).telemetry.steps, 1);
  assert.equal(legacy.telemetry.steps, undefined);
});

test('init tool returns lossless JSON when no template is installed', async () => {
  const { service } = await setup();
  const tool = createToolDefinitions(service).find((entry) => entry.name === 'milestone_init_project');
  const result = await tool.execute({ preset: 'gpu_kernel', install_templates: false }, { agent: AGENT });
  assert.equal(result.preset, 'gpu_kernel');
  assert.equal(Object.hasOwn(result, 'template_warning'), false);
  assert.deepEqual(JSON.parse(JSON.stringify(result)), result);
  await assert.rejects(() => service.relockBaseline({
    expectedBaselineId: result.baseline_id, editableTests: true, reason: 'Attempt to migrate a GPU project',
  }, { agent: AGENT }), /requires the standard code_stats evaluator/);
  assert.ok(service.protectionDenial(AGENT, 'edit', { file_path: 'tests/golden/reference.json' }));
});

test('hosted runs pass interpreter flags and ignore generated Git-ignored caches, not tracked files', async () => {
  const repo = await makeRepo({
    '.gitignore': 'common/__pycache__/\ncommon/golden.txt\n',
    'common/source.py': 'value = 1\n',
    'bench/eval.mjs': `
      import fs from 'node:fs';
      fs.mkdirSync('../common/__pycache__', { recursive: true });
      fs.writeFileSync('../common/__pycache__/source.pyc', 'ignored');
      fs.mkdirSync('../.dsh/milestone/eval-out', { recursive: true });
      fs.writeFileSync('../.dsh/milestone/eval-out/code-stats.json', JSON.stringify({
        total_loc: 5, code_files: 2, max_file_loc: 3, test_pass_rate: 1,
      }));
    `,
  });
  await repo.write('common/golden.txt', 'expected');
  assert.equal((await repo.git('add', '-f', 'common/golden.txt')).code, 0);
  assert.equal((await repo.git('commit', '-m', 'track an explicitly ignored fixture')).code, 0);
  const service = new MilestoneService({ fs, exec: repo.exec, resolveWorkingDirectory: async () => repo.root });
  const config = { executable: 'node', cwd: 'bench', args: ['--no-warnings', './eval.mjs'], protected_files: ['bench/eval.mjs', 'common/**'] };
  await service.initProject({ preset: 'code_stats', installTemplates: false, overrides: { eval_pipeline: config } }, { agent: AGENT });
  const { git, schema } = await service.projectState(AGENT);
  await service.requireTrackedPipeline(git, { eval_pipeline: { ...config, args: ['-B', './eval.mjs'] } });
  await assert.rejects(
    () => service.requireTrackedPipeline(git, { eval_pipeline: { ...config, args: ['-B', './missing.py'] } }),
    { code: 'PIPELINE_NOT_TRACKED' },
  );
  const run = await service.runEval({ hypothesis: 'an ignored cache is written in the snapshot' }, { agent: AGENT });
  assert.equal(run.record.trust_level, 'VERIFIED');

  const before = await service.environmentFingerprint(repo.root, schema);
  await repo.write('common/golden.txt', 'changed');
  const after = await service.environmentFingerprint(repo.root, schema);
  assert.ok(after.entries.some(({ path }) => path === 'common/golden.txt'));
  assert.notEqual(after.hash, before.hash);
});

test('hosted run stores a VERIFIED record with real extracted values', async () => {
  const { repo, service } = await setup();
  await initWithTemplate(repo, service);

  const result = await service.runEval(
    { hypothesis: 'Baseline measurement before changing anything' },
    { agent: AGENT, sessionId: AGENT.id },
  );
  assert.equal(result.status, 'succeeded');
  const record = result.record;
  assert.equal(record.trust_level, 'VERIFIED');
  assert.equal(record.isolation, 'worktree');
  assert.equal(record.commit_message, 'add milestone eval script');
  assert.ok(record.values.total_loc > 0);
  assert.ok(record.values.code_files >= 1);
  assert.equal(record.values.test_pass_rate, 1);
  assert.equal(record.constraints_passed, true);
  assert.equal(record.failed_constraints.length, 0);
  assert.match(record.record_hash, /^sha256:/);

  const history = await service.queryHistory({}, { agent: AGENT });
  assert.equal(history.total, 1);
  assert.equal(history.records[0].record_id, record.record_id);

  const pareto = await service.queryPareto({}, { agent: AGENT });
  assert.equal(pareto.frontier.length, 1);
  assert.equal(pareto.considered, 1);

  const annotated = await service.annotate(
    { recordId: record.record_id, observation: 'Baseline: no optimisation applied yet.' },
    { agent: AGENT },
  );
  assert.equal(annotated.agent_notes.observation, 'Baseline: no optimisation applied yet.');
});

test('changing a protected file after the baseline taints later runs', async () => {
  const { repo, service } = await setup();
  await initWithTemplate(repo, service);

  const file = path.join(repo.root, 'scripts/milestone/eval.mjs');
  await fs.appendFile(file, '\n// tweaked after baseline\n', 'utf8');
  await repo.git('add', '-A');
  await repo.git('commit', '-m', 'tamper with eval script');

  const result = await service.runEval(
    { hypothesis: 'Measurement after editing the evaluation script itself' },
    { agent: AGENT, sessionId: AGENT.id },
  );
  assert.equal(result.record.trust_level, 'TAINTED');
  const pareto = await service.queryPareto({}, { agent: AGENT });
  assert.equal(pareto.frontier.length, 0);
  assert.ok(pareto.excluded.some((entry) => entry.reason === 'TRUST_TAINTED'));
});

test('relocking adopts a corrected extractor and preserves old records across notes hydration', async () => {
  const { repo, service } = await setup();
  const initialized = await initWithTemplate(repo, service);
  const schemaFile = path.join(repo.root, '.dsh/milestone/schema.json');
  const schema = JSON.parse(await fs.readFile(schemaFile, 'utf8'));
  schema.raw_metrics.total_loc.extractor.path = '$.missing_total_loc';
  await fs.writeFile(schemaFile, `${JSON.stringify(schema, null, 2)}\n`);

  const wrong = await service.relockBaseline(
    { expectedBaselineId: initialized.baseline_id, reason: 'Review the extractor migration for the new report schema' },
    { agent: AGENT },
  );
  assert.equal(wrong.previous_baseline_id, initialized.baseline_id);
  assert.equal(wrong.published, true);
  const tainted = await service.runEval(
    { hypothesis: 'Expose the report field mismatch before correcting the extractor' },
    { agent: AGENT, sessionId: AGENT.id },
  );
  assert.equal(tainted.record.trust_level, 'TAINTED');
  assert.equal(tainted.record.baseline_id, wrong.baseline_id);

  schema.raw_metrics.total_loc.extractor.path = '$.total_loc';
  await fs.writeFile(schemaFile, `${JSON.stringify(schema, null, 2)}\n`);
  const corrected = await service.relockBaseline(
    { expectedBaselineId: wrong.baseline_id, reason: 'Accept the corrected report field after human review' },
    { agent: AGENT },
  );
  assert.notEqual(corrected.baseline_id, wrong.baseline_id);
  assert.equal(corrected.previous_baseline_id, wrong.baseline_id);
  assert.notEqual(corrected.eval_env_hash, wrong.eval_env_hash);

  const verified = await service.runEval(
    { hypothesis: 'Verify the corrected extractor under its own new baseline' },
    { agent: AGENT, sessionId: AGENT.id },
  );
  assert.equal(verified.record.trust_level, 'VERIFIED');
  assert.equal(verified.record.baseline_id, corrected.baseline_id);
  assert.ok(verified.record.values.total_loc > 0);

  const history = await service.queryHistory({ includeTainted: true }, { agent: AGENT });
  assert.equal(history.total, 2);
  const old = history.records.find((record) => record.record_id === tainted.record.record_id);
  assert.equal(old.trust_level, 'TAINTED');
  assert.equal(old.baseline_id, wrong.baseline_id);

  await fs.rm(path.join(repo.root, '.dsh/milestone'), { recursive: true, force: true });
  const restored = await service.projectState(AGENT);
  assert.equal(restored.index.baseline.baseline_id, corrected.baseline_id);
  assert.equal(restored.index.baseline.previous_baseline_id, wrong.baseline_id);
  assert.equal(restored.schema.raw_metrics.total_loc.extractor.path, '$.total_loc');
  assert.equal(restored.index.records.size, 2);
});

test('relocking rejects stale, unchanged and active-run states without rewriting history', async () => {
  const { repo, service } = await setup();
  const initialized = await initWithTemplate(repo, service);
  await assert.rejects(
    () => service.relockBaseline({ expectedBaselineId: 'bl_stale', reason: 'Reject a stale baseline identifier' }, { agent: AGENT }),
    (error) => error.code === 'INVALID_ARGUMENT' && /active baseline changed/.test(error.message),
  );
  await assert.rejects(
    () => service.relockBaseline(
      { expectedBaselineId: initialized.baseline_id, reason: 'Reject a no-op baseline lock' },
      { agent: AGENT },
    ),
    (error) => error.code === 'INVALID_ARGUMENT' && /already match/.test(error.message),
  );
  service.activeRuns.set('run_busy', { startedAt: new Date().toISOString() });
  await assert.rejects(
    () => service.relockBaseline(
      { expectedBaselineId: initialized.baseline_id, reason: 'Reject relocking while an evaluation is active' },
      { agent: AGENT },
    ),
    (error) => error.code === 'INVALID_ARGUMENT' && /active evaluations/.test(error.message),
  );
  service.activeRuns.clear();
});

test('staging a metric starts a new segment and keeps earlier records comparable only to themselves', async () => {
  const { repo, service } = await setup();
  const initialized = await initWithTemplate(repo, service);
  const first = await service.runEval(
    { hypothesis: 'Baseline measurement before the new metric exists' },
    { agent: AGENT, sessionId: AGENT.id },
  );
  assert.equal(first.record.trust_level, 'VERIFIED');

  const staged = await service.stageMetrics(
    {
      expectedBaselineId: initialized.baseline_id,
      reason: 'Add a dedicated comment-line measurement for the new report',
      overrides: {
        raw_metrics: {
          comment_loc: {
            label: 'Comment lines',
            unit: 'lines',
            goal: 'none',
            category: 'code',
            extractor: {
              source_file: '.dsh/milestone/eval-out/code-stats.json',
              type: 'jsonpath',
              path: '$.total_loc',
              dtype: 'int',
            },
          },
        },
      },
    },
    { agent: AGENT },
  );
  assert.equal(staged.staged, true);
  assert.notEqual(staged.baseline_id, initialized.baseline_id);
  assert.equal(staged.changed_metrics.find((entry) => entry.name === 'comment_loc').change, 'added');

  const second = await service.runEval(
    { hypothesis: 'Measure the newly staged metric definition' },
    { agent: AGENT, sessionId: AGENT.id },
  );
  assert.equal(second.record.trust_level, 'VERIFIED');
  assert.equal(second.record.baseline_id, staged.baseline_id);
  assert.ok(Number.isFinite(second.record.values.comment_loc));

  const snapshot = await service.panelSnapshot({ agent: AGENT });
  assert.equal(snapshot.metric_epochs.length, 2);
  const [before, after] = snapshot.metric_epochs;
  // An unchanged metric keeps its signature, so its series is not split.
  assert.equal(before.metric_hashes.total_loc, after.metric_hashes.total_loc);
  assert.equal(after.changed_metrics[0].name, 'comment_loc');
  assert.deepEqual(snapshot.records.map((record) => record.baseline_id), [initialized.baseline_id, staged.baseline_id]);
});

test('a staged derived metric backfills history without a new evaluation', async () => {
  const { repo, service } = await setup();
  const initialized = await initWithTemplate(repo, service);
  const before = await service.runEval(
    { hypothesis: 'Measure before the derived metric exists' },
    { agent: AGENT, sessionId: AGENT.id },
  );

  await service.stageMetrics(
    {
      expectedBaselineId: initialized.baseline_id,
      reason: 'Add a lines-per-file ratio computed from stored raw values',
      overrides: {
        derived_metrics: { loc_per_file: { label: 'LOC per file', unit: 'lines/file', goal: 'minimize', expr: 'total_loc / code_files' } },
      },
    },
    { agent: AGENT },
  );

  const snapshot = await service.panelSnapshot({ agent: AGENT });
  assert.equal(snapshot.records.length, 1, 'no new evaluation was needed');
  const [record] = snapshot.records;
  assert.equal(record.record_id, before.record.record_id);
  assert.ok(Number.isFinite(record.values.loc_per_file));
  assert.deepEqual(record.derived_recomputed, ['loc_per_file']);

  // The frozen record is untouched: the value exists only in the projection.
  const raw = JSON.parse(await fs.readFile(path.join(repo.root, '.dsh/milestone/records.jsonl'), 'utf8')
    .then((text) => text.split('\n').filter(Boolean).map((line) => JSON.parse(line)).find((event) => event.type === 'record.committed').payload.record)
    .then((record) => JSON.stringify(record)));
  assert.equal(raw.computed_values.loc_per_file, undefined);
});

test('staging refuses an identical definition or a stale baseline', async () => {
  const { repo, service } = await setup();
  const initialized = await initWithTemplate(repo, service);
  await assert.rejects(
    () => service.stageMetrics(
      {
        expectedBaselineId: initialized.baseline_id,
        reason: 'Reject an unchanged metric definition',
        overrides: { raw_metrics: {} },
      },
      { agent: AGENT },
    ),
    (error) => error.code === 'INVALID_ARGUMENT',
  );
  await assert.rejects(
    () => service.stageMetrics(
      { expectedBaselineId: 'bl_stale', reason: 'Reject a stale baseline identifier', overrides: { raw_metrics: {} } },
      { agent: AGENT },
    ),
    (error) => error.code === 'INVALID_ARGUMENT',
  );
});

test('the eval tool returns a run_id immediately instead of stalling the turn', async () => {
  const { repo, service } = await setup();
  await initWithTemplate(repo, service);
  // A pipeline that takes clearly longer than the tool call must not block it.
  await repo.write('scripts/milestone/eval.mjs', [
    "import { spawnSync } from 'node:child_process';",
    "spawnSync(process.execPath, ['-e', 'setTimeout(() => {}, 600)']);",
    "console.log('{}');",
  ].join('\n'));
  await repo.git('add', '-A');
  await repo.git('commit', '-m', 'slow eval');

  const definitions = createToolDefinitions(service, { version: '0.1.0' });
  const runTool = definitions.find((definition) => definition.name === 'milestone_run_eval');
  const startedAt = Date.now();
  const started = await runTool.execute({ hypothesis: 'A slow pipeline must not block the tool call' }, { agent: AGENT });
  const elapsed = Date.now() - startedAt;

  assert.equal(started.status, 'running');
  assert.equal(started.background, true);
  assert.match(started.poll, /get_run/);
  assert.ok(elapsed < 500, `the tool call blocked for ${elapsed} ms`);

  const settled = await waitForRun(service, started.run_id);
  assert.ok(settled.status === 'succeeded' || settled.status === 'failed');
});

test('wait: true still returns the finished record synchronously', async () => {
  const { repo, service } = await setup();
  await initWithTemplate(repo, service);
  const definitions = createToolDefinitions(service, { version: '0.1.0' });
  const runTool = definitions.find((definition) => definition.name === 'milestone_run_eval');
  const result = await runTool.execute(
    { hypothesis: 'A caller that wants the value may still wait', wait: true },
    { agent: AGENT },
  );
  assert.equal(result.status, 'succeeded');
  assert.equal(result.record.trust_level, 'VERIFIED');
});

test('a background failure is recorded and readable through get_run', async () => {
  const { repo, service } = await setup();
  await initWithTemplate(repo, service);
  await repo.write('scripts/milestone/eval.mjs', 'process.exit(4);\n');
  await repo.git('add', '-A');
  await repo.git('commit', '-m', 'break the eval script');

  const definitions = createToolDefinitions(service, { version: '0.1.0' });
  const runTool = definitions.find((definition) => definition.name === 'milestone_run_eval');
  const started = await runTool.execute({ hypothesis: 'The background run is expected to fail' }, { agent: AGENT });
  const settled = await waitForRun(service, started.run_id);
  assert.equal(settled.status, 'failed');
  assert.equal(settled.active, false);
});

/** Poll one run until it settles, the way an Agent would. */
async function waitForRun(service, runId, timeoutMs = 8000) {
  const started = Date.now();
  for (;;) {
    const state = await service.getRun({ runId }, { agent: AGENT });
    if (state.status !== 'running' || (!state.active && state.status === 'running')) return state;
    if (Date.now() - started > timeoutMs) return state;
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
}

test('an uncommitted change outside the pinned commit taints the run', async () => {
  const { repo, service } = await setup();
  await initWithTemplate(repo, service);
  await repo.write('notes.txt', 'scratch\n');

  const result = await service.runEval(
    { hypothesis: 'Measurement with unrelated uncommitted work present' },
    { agent: AGENT, sessionId: AGENT.id },
  );
  assert.equal(result.record.trust_level, 'TAINTED');
  assert.match(result.record.isolation, /worktree/);
});

test('a failing pipeline produces no record and reports its exit code', async () => {
  const { repo, service } = await setup();
  await initWithTemplate(repo, service);
  await repo.write('scripts/milestone/eval.mjs', 'process.exit(3);\n');
  await repo.git('add', '-A');
  await repo.git('commit', '-m', 'break the eval script');

  await assert.rejects(
    () =>
      service.runEval({ hypothesis: 'This run is expected to fail on purpose' }, { agent: AGENT, sessionId: AGENT.id }),
    (error) => error.code === 'RUN_FAILED' && /exited with code 3/.test(error.message),
  );

  const history = await service.queryHistory({}, { agent: AGENT });
  assert.equal(history.total, 0);
});

test('runs before initialisation are refused', async () => {
  const { service } = await setup();
  await assert.rejects(
    () => service.runEval({ hypothesis: 'Nothing initialised yet at all' }, { agent: AGENT }),
    (error) => error.code === 'NOT_INITIALIZED',
  );
});

test('the protection guard denies baseline writes and allows source edits', async () => {
  const { repo, service } = await setup();
  await initWithTemplate(repo, service);
  await service.projectState(AGENT);

  const denied = service.protectionDenial(AGENT, 'write', { path: 'scripts/milestone/eval.mjs' });
  assert.ok(denied, 'expected the pipeline script to be protected');
  assert.match(denied.reason, /protected baseline file/);

  assert.equal(service.protectionDenial(AGENT, 'write', { path: 'src/main.c' }), undefined);
  assert.equal(service.protectionDenial(AGENT, 'read', { file_path: '.dsh/milestone/records.jsonl' }), undefined);
  assert.equal(service.protectionDenial(AGENT, 'glob', { path: '.dsh/milestone/runs' }), undefined);
  assert.equal(service.protectionDenial(undefined, 'cordis_inspect_list', {}), undefined);
  assert.equal(service.protectionDenial(AGENT, 'write', { file_path: 'tests/unit.test.js' }), undefined);
  assert.equal(service.protectionDenial(AGENT, 'apply_patch', {
    input: '*** Begin Patch\n*** Update File: src/app.js\n@@\n-old\n+new\n*** Add File: tests/app.test.js\n+test\n*** End Patch\n',
  }), undefined);
  assert.ok(service.protectionDenial(AGENT, 'edit', { file_path: '.dsh/milestone/schema.json' }));
  assert.ok(service.protectionDenial(AGENT, 'delete_file', { path: 'scripts/milestone/eval.mjs' }));
  assert.ok(service.protectionDenial(AGENT, 'write', { path: path.join(repo.root, 'scripts/milestone/eval.mjs') }));
  assert.ok(service.protectionDenial(AGENT, 'apply_patch', {
    input: '*** Begin Patch\n*** Update File: scripts/milestone/eval.mjs\n@@\n-old\n+new\n*** End Patch\n',
  }));
  assert.ok(service.protectionDenial(AGENT, 'apply_patch', {
    patch: '--- a/.dsh/milestone/schema.json\n+++ b/.dsh/milestone/schema.json\n@@ -1 +1 @@\n-{}\n+{"x":1}\n',
  }));
  assert.equal(service.protectionDenial(AGENT, 'apply_patch', {
    input: '*** Begin Patch\n*** Update File: src/app.js\n@@\n-old\n+new\n*** End Patch\n',
  }), undefined);
});

test('code_stats measures the committed tests without treating test edits as baseline drift', async () => {
  const { repo, service } = await setup();
  const init = await initWithTemplate(repo, service);
  const file = 'tests/unit.test.js';
  for (const pass of [false, true]) {
    await repo.write(file, `require('node:assert').ok(${pass});\n`);
    const { record } = await service.runEval({
      hypothesis: 'Measure the current test suite', commitPaths: [file], commitMessage: `Test pass: ${pass}`,
    }, { agent: AGENT });
    assert.equal(record.baseline_id, init.baseline_id);
    assert.equal(record.trust_level, 'VERIFIED');
    assert.equal(record.values.test_pass_rate, Number(pass));
    assert.equal(record.constraints_passed, pass);
    assert.deepEqual(record.failed_constraints, pass ? [] : ['tests_green']);
  }
});

test('legacy code_stats migration requires review and retains narrower test protection', async () => {
  const { repo, service } = await setup();
  const agent = AGENT;
  const entry = 'scripts/milestone/eval.mjs';
  const protected_files = [entry, 'tests/**', 'tests/golden/**'];
  await repo.write('tests/unit.test.js', '// original');
  const init = await service.initProject({ preset: 'code_stats', overrides: { eval_pipeline: { protected_files } } }, { agent });
  const other = { id: 'other' };
  await service.projectState(other);
  const denied = (file_path) => service.protectionDenial(other, 'edit', { file_path });
  const tools = new Map(createToolDefinitions(service).map(tool => [tool.name, tool]));
  const history = tools.get('milestone_query_and_branch');
  const value = await history.execute({ action: 'query_history' }, { agent });
  assert.ok(history.output.render({}, value)[0].text.includes(init.baseline_id));
  const migrate = () => tools.get('milestone_relock_baseline').execute({
    expected_baseline_id: value.baseline_id, editable_tests: true, reason: 'Develop tests alongside the implementation',
  }, { agent });
  assert.ok(denied('tests/unit.test.js'));
  await assert.rejects(migrate, /APPROVAL_REQUIRED/);
  assert.deepEqual((await service.projectState(agent)).schema.eval_pipeline.protected_files, protected_files);
  service.confirmGovernance = async () => {
    await repo.write('tests/unit.test.js', '// drift');
    return { approved: true };
  };
  await assert.rejects(migrate, /changed during approval/);
  await assert.rejects(migrate, /baseline drift/);
  await repo.write('tests/unit.test.js', '// original');
  service.confirmGovernance = async ({ summary }) => {
    assert.match(summary.en, /remove tests\/\*\*/);
    return { approved: true };
  };
  const result = await migrate();
  assert.notEqual(result.baseline_id, init.baseline_id);
  assert.deepEqual(result.protected_files, [entry, 'tests/golden/**']);
  assert.equal(denied('tests/unit.test.js'), undefined);
  assert.ok(denied('tests/golden/reference.json'));
  assert.ok(denied(entry));
  const { schema, index } = await service.projectState(agent);
  assert.deepEqual(index.baselines[0].protected_files, protected_files);
  assert.equal((await service.environmentFingerprint(repo.root, schema)).hash, result.eval_env_hash);
});

test('sandboxed runs use a self-contained clone with local Git metadata', async () => {
  const repo = await makeRepo();
  const exec = makeExec();
  exec.sandboxAvailable = true;
  const service = new MilestoneService({
    fs,
    exec,
    config: { milestoneDir: '.dsh/milestone' },
    logger: silentLogger,
    resolveWorkingDirectory: async () => repo.root,
  });
  await initWithTemplate(repo, service);

  const result = await service.runEval(
    { hypothesis: 'Verify that a sandboxed snapshot can run Git commands' },
    { agent: AGENT, sessionId: AGENT.id },
  );
  assert.equal(result.record.trust_level, 'VERIFIED');
  assert.equal(result.record.isolation, 'clone');
  assert.equal(result.record.values.test_pass_rate, 1);
  await assert.rejects(() => fs.stat(path.join('/tmp', `milestone-${result.run_id}`)), /ENOENT/);
});

test('the panel snapshot exposes history and the frontier without writes', async () => {
  const { repo, service } = await setup();
  await initWithTemplate(repo, service);
  const run = await service.runEval(
    { hypothesis: 'Snapshot must include this measurement' },
    { agent: AGENT, sessionId: AGENT.id },
  );

  const snapshot = await service.panelSnapshot({ agent: AGENT });
  assert.equal(snapshot.initialized, true);
  assert.equal(snapshot.project, 'Software engineering metrics');
  assert.equal(snapshot.records.length, 1);
  assert.equal(snapshot.records[0].record_id, run.record.record_id);
  assert.equal(snapshot.records[0].commit_message, 'add milestone eval script');
  assert.deepEqual(snapshot.frontier, [run.record.record_id]);
  assert.ok(snapshot.objectives.length >= 1);
});

test('unknown presets list what is available', async () => {
  const { service } = await setup();
  await assert.rejects(
    () => service.initProject({ preset: 'nope' }, { agent: AGENT }),
    (error) => error.code === 'UNKNOWN_PRESET' && Array.isArray(error.details.available),
  );
});

test('the panel scopes records to the calling Session unless asked for the repository', async () => {
  const { repo, service } = await setup();
  await initWithTemplate(repo, service);
  await service.runEval({ hypothesis: 'scope check' }, { agent: AGENT, sessionId: AGENT.id });

  const byDefault = await service.panelSnapshot({ agent: AGENT });
  assert.equal(byDefault.scope, 'repo');
  assert.equal(byDefault.records.length, 1);
  assert.equal(byDefault.records[0].session_id, AGENT.id);

  const own = await service.panelSnapshot({ agent: AGENT, scope: 'session' });
  assert.equal(own.scope, 'session');
  assert.equal(own.records.length, 1);
});

test('records written by another Session stay visible in the repository scope', async () => {
  const { repo, service } = await setup();
  await initWithTemplate(repo, service);
  await service.runEval({ hypothesis: 'from the current session' }, { agent: AGENT, sessionId: AGENT.id });

  const other = { id: 'session-other', ctx: AGENT.ctx };
  await service.runEval({ hypothesis: 'from a second session' }, { agent: other, sessionId: other.id });

  const own = await service.panelSnapshot({ agent: AGENT, scope: 'session' });
  assert.deepEqual(own.records.map(record => record.session_id), [AGENT.id]);

  const all = await service.panelSnapshot({ agent: AGENT });
  assert.deepEqual(all.records.map(record => record.session_id), [AGENT.id, other.id]);
  assert.deepEqual(all.sessions.map(session => session.records), [1, 1]);
});

test('a successful run publishes the journal to a sidecar note', async () => {
  const { repo, service } = await setup();
  await initWithTemplate(repo, service);
  const result = await service.runEval({ hypothesis: 'publish the journal' }, { agent: AGENT, sessionId: AGENT.id });

  const notes = await repo.git('notes', '--ref=milestone', 'list');
  assert.match(String(notes.stdout).trim(), /^[0-9a-f]{40}\s+[0-9a-f]{40}$/m);

  const envelope = String((await repo.git('notes', '--ref=milestone', 'show', result.record.commit)).stdout);
  const parsed = JSON.parse(envelope);
  assert.equal(parsed.version, 1);
  assert.match(parsed.records_jsonl, /record\.committed/);
  assert.match(parsed.schema_json, /code_stats/);
});

test('a checkout without a local journal hydrates it from the sidecar note', async () => {
  const { repo, service } = await setup();
  await initWithTemplate(repo, service);
  await service.runEval({ hypothesis: 'hydrate on a fresh checkout' }, { agent: AGENT, sessionId: AGENT.id });

  await fs.rm(path.join(repo.root, '.dsh/milestone'), { recursive: true, force: true });
  await assert.rejects(() => fs.readFile(path.join(repo.root, '.dsh/milestone/records.jsonl'), 'utf8'));

  const snapshot = await service.panelSnapshot({ agent: AGENT });
  assert.equal(snapshot.initialized, true);
  assert.equal(snapshot.records.length, 1);
  assert.ok(await fs.readFile(path.join(repo.root, '.dsh/milestone/records.jsonl'), 'utf8'));
});

test('a cached journal observes in-place truncation once the sidecar is archived', async () => {
  const { repo, service } = await setup();
  const initial = await initWithTemplate(repo, service);
  await service.runEval({ hypothesis: 'publish before a deliberate reset' }, { agent: AGENT });
  const { journal } = await service.context(AGENT);
  await fs.truncate(journal.file, 0);
  const restored = await Promise.all([service.projectState(AGENT), service.projectState(AGENT)]);
  assert.equal(restored[0].journal, restored[1].journal);
  assert.equal(restored[0].index.baseline.baseline_id, initial.baseline_id);

  assert.equal((await repo.git('update-ref', 'refs/notes/milestone-test-backup', 'refs/notes/milestone')).code, 0);
  assert.equal((await repo.git('update-ref', '-d', 'refs/notes/milestone')).code, 0);
  const ino = (await fs.stat(journal.file)).ino;
  await fs.truncate(journal.file, 0);
  assert.equal((await fs.stat(journal.file)).ino, ino);
  const reset = await service.initProject({ preset: 'code_stats', installTemplates: false }, { agent: AGENT });
  assert.notEqual(reset.baseline_id, initial.baseline_id);
  assert.equal((await service.projectState(AGENT)).index.records.size, 0);
});

test('tiered metric governance lets bootstrap and additive changes run autonomously, gating breaking edits', async () => {
  const approvals = [];
  let allowApproval = false;
  const repo = await makeRepo();
  const service = new MilestoneService({
    fs,
    exec: makeExec(),
    config: { milestoneDir: '.dsh/milestone' },
    logger: silentLogger,
    resolveWorkingDirectory: async () => repo.root,
    confirmGovernance: async (request) => {
      approvals.push(request);
      return { approved: allowApproval, reason: allowApproval ? 'ok' : 'denied in test' };
    },
  });
  const init = await initWithTemplate(repo, service);
  const tools = new Map(createToolDefinitions(service, { version: '0.1.0' }).map((t) => [t.name, t]));
  const stageTool = tools.get('milestone_stage_metrics');
  const relockTool = tools.get('milestone_relock_baseline');

  // 1. Bootstrap tier (0 VERIFIED runs): redefining an existing metric & adding constraints is autonomous.
  const boot = await stageTool.execute(
    {
      expected_baseline_id: init.baseline_id,
      reason: 'Calibrate initial code_files goal before any verified baseline run exists',
      raw_metrics: { code_files: { label: 'Tracked source files', unit: 'files', goal: 'minimize' } },
      add_constraints: ['code_files >= 1'],
    },
    { agent: AGENT, callId: 'call_boot' },
  );
  assert.equal(boot.governance_tier, 'bootstrap');
  assert.equal(boot.approval, 'autonomous');
  assert.equal(approvals.length, 0);

  // Direct relock by Agent always requires review, even before VERIFIED runs.
  const schemaPath = path.join(repo.root, '.dsh/milestone/schema.json');
  const edited = JSON.parse(await fs.readFile(schemaPath, 'utf8'));
  edited.project = 'Renamed directly';
  await fs.writeFile(schemaPath, `${JSON.stringify(edited, null, 2)}\n`);
  await assert.rejects(
    () => relockTool.execute(
      { expected_baseline_id: boot.baseline_id, reason: 'Attempt unapproved direct relock' },
      { agent: AGENT, callId: 'call_relock_deny' },
    ),
    /APPROVAL_REQUIRED/,
  );
  assert.equal(approvals.length, 1);

  allowApproval = true;
  const approvedRelock = await relockTool.execute(
    { expected_baseline_id: boot.baseline_id, reason: 'Human approved direct relock' },
    { agent: AGENT, callId: 'call_relock_ok' },
  );
  assert.equal(approvedRelock.approval, 'user-approved');

  // Record a VERIFIED run to leave the bootstrap phase.
  const firstRun = await service.runEval(
    { hypothesis: 'Establish first verified run' },
    { agent: AGENT, sessionId: AGENT.id },
  );
  assert.equal(firstRun.record.trust_level, 'VERIFIED');

  // 2. Additive tier (after VERIFIED history): adding new metrics + constraints is autonomous.
  allowApproval = false;
  const beforeAdditiveCount = approvals.length;
  const additive = await stageTool.execute(
    {
      expected_baseline_id: approvedRelock.baseline_id,
      reason: 'Add derived density metric and non-breaking constraint',
      derived_metrics: { loc_per_file: { expr: 'total_loc / code_files', unit: 'lines/file', goal: 'minimize' } },
      add_constraints: ['loc_per_file > 0'],
    },
    { agent: AGENT, callId: 'call_add' },
  );
  assert.equal(additive.governance_tier, 'additive');
  assert.equal(additive.approval, 'autonomous');
  assert.equal(approvals.length, beforeAdditiveCount);

  // An additive request cannot silently launder an unapproved protected-file tamper.
  const evalPath = path.join(repo.root, 'scripts/milestone/eval.mjs');
  const cleanEval = await fs.readFile(evalPath, 'utf8');
  await fs.appendFile(evalPath, '\n// unapproved edit\n', 'utf8');
  await assert.rejects(
    () => stageTool.execute(
      {
        expected_baseline_id: additive.baseline_id,
        reason: 'Attempt additive metric while eval.mjs is tampered',
        derived_metrics: { extra_metric: { expr: 'total_loc + 1', unit: 'lines', goal: 'none' } },
      },
      { agent: AGENT, callId: 'call_tamper_launder' },
    ),
    /APPROVAL_REQUIRED/,
  );
  await fs.writeFile(evalPath, cleanEval, 'utf8');

  // 3. Review-required tier: modifying or removing an existing metric fails closed without touching schema.json.
  const diskBefore = await fs.readFile(schemaPath, 'utf8');
  await assert.rejects(
    () => stageTool.execute(
      {
        expected_baseline_id: additive.baseline_id,
        reason: 'Try flipping goal of existing metric without approval',
        raw_metrics: { total_loc: { goal: 'maximize' } },
      },
      { agent: AGENT, callId: 'call_break_deny' },
    ),
    /APPROVAL_REQUIRED/,
  );
  assert.equal(await fs.readFile(schemaPath, 'utf8'), diskBefore, 'schema.json must stay untouched when rejected');

  allowApproval = true;
  const approvedBreak = await stageTool.execute(
    {
      expected_baseline_id: additive.baseline_id,
      reason: 'Flip goal with explicit human approval',
      raw_metrics: { total_loc: { goal: 'maximize' } },
      remove_metrics: ['loc_per_file'],
      constraints: ['test_pass_rate >= 1.0'],
    },
    { agent: AGENT, callId: 'call_break_ok' },
  );
  assert.equal(approvedBreak.governance_tier, 'review_required');
  assert.equal(approvedBreak.approval, 'user-approved');
});

test('Pareto frontier isolates superseded raw and transitive-derived metric epochs', async () => {
  const { repo, service } = await setup();
  const init = await initWithTemplate(repo, service);

  // Add a derived objective `loc_per_file` before the first run.
  const b1 = await service.stageMetrics(
    {
      expectedBaselineId: init.baseline_id,
      reason: 'Track loc_per_file as a minimize objective',
      overrides: {
        derived_metrics: { loc_per_file: { expr: 'total_loc / code_files', unit: 'lines/file', goal: 'minimize' } },
      },
    },
    { agent: AGENT },
  );

  const writeStatsScript = (payload) => [
    "import fs from 'node:fs';",
    "fs.mkdirSync('.dsh/milestone/eval-out', { recursive: true });",
    `fs.writeFileSync('.dsh/milestone/eval-out/code-stats.json', JSON.stringify(${JSON.stringify(payload)}));`,
  ].join('\n');

  await repo.write('scripts/milestone/eval.mjs', writeStatsScript({
    total_loc: 4,
    code_files: 2,
    max_file_loc: 4,
    test_pass_rate: 1,
  }));
  await repo.git('add', '-A');
  await repo.git('commit', '-m', 'epoch 1 report');
  const b1Relocked = await service.relockBaseline(
    { expectedBaselineId: b1.baseline_id, reason: 'Lock epoch 1 evaluator' },
    { agent: AGENT },
  );
  const oldRun = await service.runEval({ hypothesis: 'Epoch 1 measurement' }, { agent: AGENT, sessionId: AGENT.id });
  assert.equal(oldRun.record.trust_level, 'VERIFIED');

  // Change ONLY the derived formula (not raw extractors): oldRun remains comparable and stays on the frontier.
  const b2 = await service.stageMetrics(
    {
      expectedBaselineId: b1Relocked.baseline_id,
      reason: 'Scale derived metric without altering raw extractors',
      overrides: {
        derived_metrics: { loc_per_file: { expr: '(total_loc * 2) / code_files', unit: 'lines/file', goal: 'minimize' } },
      },
    },
    { agent: AGENT },
  );
  const afterFormulaChange = await service.queryPareto({ objectives: [{ metric: 'loc_per_file' }] }, { agent: AGENT });
  assert.deepEqual(afterFormulaChange.frontier.map((r) => r.record_id), [oldRun.record.record_id]);

  // Now change the underlying raw extractor for `total_loc` and emit a larger number in Epoch 2.
  await repo.write('scripts/milestone/eval.mjs', writeStatsScript({
    measured_loc: 100,
    code_files: 2,
    max_file_loc: 50,
    test_pass_rate: 1,
  }));
  await repo.git('add', '-A');
  await repo.git('commit', '-m', 'epoch 2 report');
  await service.stageMetrics(
    {
      expectedBaselineId: b2.baseline_id,
      reason: 'Switch total_loc to measured_loc JSON field',
      overrides: {
        raw_metrics: { total_loc: { extractor: { path: '$.measured_loc' } } },
      },
    },
    { agent: AGENT },
  );
  const newRun = await service.runEval({ hypothesis: 'Epoch 2 measurement' }, { agent: AGENT, sessionId: AGENT.id });
  assert.equal(newRun.record.trust_level, 'VERIFIED');

  // Even on derived-only objective `loc_per_file`, oldRun's raw dependency `total_loc` changed extractor!
  const derivedPareto = await service.queryPareto({ objectives: [{ metric: 'loc_per_file' }] }, { agent: AGENT });
  assert.deepEqual(derivedPareto.frontier.map((r) => r.record_id), [newRun.record.record_id]);
  assert.ok(derivedPareto.excluded.some((e) => e.record_id === oldRun.record.record_id && e.reason === 'OUTDATED_DEFINITION'));

  const withOutdated = await service.queryPareto(
    { objectives: [{ metric: 'loc_per_file' }], includeOutdated: true },
    { agent: AGENT },
  );
  assert.deepEqual(withOutdated.frontier.map((r) => r.record_id), [oldRun.record.record_id]);

  const snap = await service.panelSnapshot({ agent: AGENT });
  assert.deepEqual(snap.frontier, [newRun.record.record_id]);
  assert.ok(snap.excluded.some((e) => e.record_id === oldRun.record.record_id && e.reason === 'OUTDATED_DEFINITION'));
});

test('derived metrics evaluate in dependency order, clear stale values on domain error, and re-check constraints', async () => {
  const { repo, service } = await setup();
  const init = await initWithTemplate(repo, service);

  // Declare `outer` BEFORE `inner` in object key order to exercise topological evaluation.
  const staged = await service.stageMetrics(
    {
      expectedBaselineId: init.baseline_id,
      reason: 'Add reverse-ordered derived chain',
      overrides: {
        derived_metrics: {
          outer: { expr: 'inner + 5', unit: 'lines', goal: 'minimize' },
          inner: { expr: 'total_loc * 2', unit: 'lines', goal: 'none' },
        },
        add_constraints: [{ id: 'outer_pos', expr: 'outer > 0', severity: 'hard' }],
      },
    },
    { agent: AGENT },
  );

  const run = await service.runEval({ hypothesis: 'Run with chained derived metrics' }, { agent: AGENT, sessionId: AGENT.id });
  assert.equal(run.record.values.outer, run.record.values.total_loc * 2 + 5);
  assert.equal(run.record.constraints_passed, true);

  // Now alter `inner` so it divides by zero -> `inner` and `outer` become null, and `outer > 0` fails!
  await service.stageMetrics(
    {
      expectedBaselineId: staged.baseline_id,
      reason: 'Force domain error to verify null override and constraint re-check',
      overrides: {
        derived_metrics: {
          inner: { expr: 'total_loc / 0', unit: 'lines', goal: 'none' },
        },
      },
    },
    { agent: AGENT },
  );

  const fetched = await service.getRun({ runId: run.run_id }, { agent: AGENT });
  assert.equal(fetched.record.values.inner, null);
  assert.equal(fetched.record.values.outer, null);
  assert.equal(fetched.record.constraints_passed, false);
  assert.ok(fetched.record.failed_constraints.includes('outer_pos'));
});

test('dirtying the working tree after a background run starts does not taint the pinned commit', async () => {
  const { repo, service } = await setup();
  await initWithTemplate(repo, service);
  await repo.write('scripts/milestone/eval.mjs', [
    "import { spawnSync } from 'node:child_process';",
    "import fs from 'node:fs';",
    "spawnSync(process.execPath, ['-e', 'setTimeout(() => {}, 350)']);",
    "fs.mkdirSync('.dsh/milestone/eval-out', { recursive: true });",
    "fs.writeFileSync('.dsh/milestone/eval-out/code-stats.json', JSON.stringify({ total_loc: 12, code_files: 1, max_file_loc: 12, test_pass_rate: 1 }));",
  ].join('\n'));
  await repo.git('add', '-A');
  await repo.git('commit', '-m', 'pinned slow eval');
  const state = await service.projectState(AGENT);
  await service.relockBaseline(
    { expectedBaselineId: state.index.baseline.baseline_id, reason: 'Lock slow eval script' },
    { agent: AGENT },
  );

  const runTool = createToolDefinitions(service, { version: '0.1.0' }).find((t) => t.name === 'milestone_run_eval');
  const started = await runTool.execute({ hypothesis: 'Background run pinned before edits' }, { agent: AGENT });
  assert.equal(started.status, 'running');

  // Immediately modify the working tree while the background run is still executing!
  await repo.write('scratch-during-eval.js', 'export const editedWhileRunning = true;\n');

  const settled = await waitForRun(service, started.run_id);
  assert.equal(settled.status, 'succeeded');
  assert.equal(settled.record.trust_level, 'VERIFIED');
});

test('a record keeps the schema hash it was measured under when history is read', async () => {
  const { repo, service } = await setup();
  await initWithTemplate(repo, service);
  const run = await service.runEval(
    { hypothesis: 'Record a schema hash while one hard constraint evaluates' },
    { agent: AGENT, sessionId: AGENT.id },
  );
  const state = await service.projectState(AGENT);
  assert.equal(run.record.schema_hash, state.index.baseline.schema_hash);

  // Reading re-evaluates constraints against the current schema; that must not
  // cache anything on the schema object and drift the hash.
  await service.getRun({ runId: run.run_id }, { agent: AGENT });
  await service.panelSnapshot({ agent: AGENT });
  const afterReads = await service.projectState(AGENT);
  assert.equal(afterReads.index.baseline.schema_hash, run.record.schema_hash);
});

test('staging refuses a schema edit that landed while its approval was pending', async () => {
  const repo = await makeRepo();
  let releaseApproval;
  let approvalStarted;
  const gate = new Promise((resolve) => { releaseApproval = resolve; });
  const requested = new Promise((resolve) => { approvalStarted = resolve; });
  const service = new MilestoneService({
    fs,
    exec: makeExec(),
    config: { milestoneDir: '.dsh/milestone' },
    logger: silentLogger,
    resolveWorkingDirectory: async () => repo.root,
    confirmGovernance: async () => {
      approvalStarted();
      await gate;
      return { approved: true };
    },
  });
  const init = await initWithTemplate(repo, service);
  await service.runEval(
    { hypothesis: 'Establish verified history so redefining a metric needs approval' },
    { agent: AGENT, sessionId: AGENT.id },
  );

  const staging = service.stageMetrics(
    {
      expectedBaselineId: init.baseline_id,
      reason: 'Flip an existing objective direction, which the human must approve',
      overrides: { raw_metrics: { total_loc: { goal: 'maximize' } } },
    },
    { agent: AGENT, actor: 'agent' },
  );
  await Promise.race([
    requested,
    new Promise((_, reject) => setTimeout(() => reject(new Error('approval was never requested')), 5000)),
  ]);

  const schemaPath = path.join(repo.root, '.dsh/milestone/schema.json');
  const concurrent = JSON.parse(await fs.readFile(schemaPath, 'utf8'));
  concurrent.project = 'Concurrent edit';
  await fs.writeFile(schemaPath, `${JSON.stringify(concurrent, null, 2)}\n`);
  releaseApproval();

  await assert.rejects(staging, /changed while this metric change was being prepared/);
  // The concurrent writer's file is left alone rather than clobbered by staging.
  assert.equal(JSON.parse(await fs.readFile(schemaPath, 'utf8')).project, 'Concurrent edit');
});

test('an active evaluation only blocks rule changes inside its own repository', async () => {
  const repoA = await makeRepo();
  const repoB = await makeRepo();
  const service = new MilestoneService({
    fs,
    exec: makeExec(),
    config: { milestoneDir: '.dsh/milestone' },
    logger: silentLogger,
    resolveWorkingDirectory: async (agent) => (agent?.id === 'repo_b' ? repoB.root : repoA.root),
  });
  const agentB = { id: 'repo_b' };
  await initWithTemplate(repoA, service);
  await repoA.write('scripts/milestone/eval.mjs', [
    "import fs from 'node:fs';",
    "import { setTimeout as delay } from 'node:timers/promises';",
    'await delay(900);',
    "fs.mkdirSync('.dsh/milestone/eval-out', { recursive: true });",
    "fs.writeFileSync('.dsh/milestone/eval-out/code-stats.json', JSON.stringify({ total_loc: 20, code_files: 2, max_file_loc: 10, test_pass_rate: 1 }));",
  ].join('\n'));
  await repoA.git('add', '-A');
  await repoA.git('commit', '-m', 'slow evaluator for repo A');
  const stateA = await service.projectState(AGENT);
  await service.relockBaseline(
    { expectedBaselineId: stateA.index.baseline.baseline_id, reason: 'Lock the slow evaluator script' },
    { agent: AGENT },
  );

  const started = await service.runEval(
    { hypothesis: 'Background run that outlives the next staging call', background: true },
    { agent: AGENT, sessionId: AGENT.id },
  );
  assert.equal(started.status, 'running');

  const activeA = await service.projectState(AGENT);
  await assert.rejects(
    () => service.stageMetrics(
      {
        expectedBaselineId: activeA.index.baseline.baseline_id,
        reason: 'Stage while this repository still evaluates',
        overrides: { raw_metrics: { extra_files: { label: 'Extra files', unit: 'files', goal: 'none', extractor: { source_file: 'code-stats.json', type: 'jsonpath', path: '$.code_files', dtype: 'int' } } } },
      },
      { agent: AGENT },
    ),
    /Wait for active evaluations/,
  );

  // Repository B is untouched by repository A's in-flight run.
  const initB = await service.initProject({ preset: 'code_stats' }, { agent: agentB });
  const stagedB = await service.stageMetrics(
    {
      expectedBaselineId: initB.baseline_id,
      reason: 'Calibrate repository B defaults mid-bootstrap',
      overrides: { raw_metrics: { code_files: { goal: 'minimize' } } },
    },
    { agent: agentB },
  );
  assert.equal(stagedB.approval, 'autonomous');

  const settled = await waitForRun(service, started.run_id);
  assert.equal(settled.status, 'succeeded');
});
