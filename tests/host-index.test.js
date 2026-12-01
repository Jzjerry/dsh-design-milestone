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
  const effects = [];
  const handlers = new Map();
  let guard;
  const ctx = {
    subprocess: subprocessShim(),
    logger: { info() {}, warn() {} },
    tools: {
      register(definition) {
        registered.push(definition.name);
        return () => {};
      },
      guard(callback) {
        guard = callback;
        return () => {};
      },
    },
    get(name) {
      if (name === 'workingDirectory') return { ensure: async () => repoRoot };
      return undefined;
    },
    effect(callback) {
      effects.push(callback());
      return () => {};
    },
    on(name, handler) {
      handlers.set(name, handler);
      return () => {};
    },
  };
  return { ctx, registered, handlers, getGuard: () => guard, options };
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
  assert.match(
    guard({ agent: { id: 'session_test' }, name: 'write', arguments: { path: 'scripts/milestone/eval.mjs' } })
      .reason,
    /protected baseline file/,
  );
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
