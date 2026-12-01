import assert from 'node:assert/strict';
import test from 'node:test';
import { apply } from '../src/host/index.js';
import { makeRepo } from './helpers.js';

function mockContext(repoRoot) {
  const registered = [];
  const effects = [];
  let guard;
  const ctx = {
    subprocess: {},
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
    on() {
      return () => {};
    },
  };
  return { ctx, registered, getGuard: () => guard };
}

test('the registered DSH guard returns undefined for allowed and agent-less calls', async () => {
  const repo = await makeRepo();
  const { ctx, registered, getGuard } = mockContext(repo.root);
  const service = apply(ctx, {});
  assert.deepEqual(registered, [
    'milestone_init_project',
    'milestone_relock_baseline',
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
