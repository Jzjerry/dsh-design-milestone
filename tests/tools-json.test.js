import assert from 'node:assert/strict';
import test from 'node:test';
import { createToolDefinitions } from '../src/host/tools.js';

/**
 * DSH rejects a tool value that does not survive a JSON round trip, so the tool
 * layer normalises before returning. `publish_warning` is the field that used to
 * be `undefined` on a successful relock and failed the whole call.
 */
function serviceReturning(value) {
  return {
    async relockBaseline() {
      return value;
    },
  };
}

function relockOf(service) {
  return createToolDefinitions(service, { version: 'test' })
    .find((definition) => definition.name === 'milestone_relock_baseline');
}

test('a relock value with an undefined warning is returned as lossless JSON', async () => {
  const relock = relockOf(serviceReturning({
    previous_baseline_id: 'bl_old',
    baseline_id: 'bl_new',
    commit: null,
    published: true,
    publish_warning: undefined,
    changed_metrics: [{ name: 'total_loc', change: 'modified', detail: undefined }],
    nested: { ok: true, missing: undefined },
  }));

  const value = await relock.execute(
    { expected_baseline_id: 'bl_old', reason: 'reviewed the extractor fix' },
    { agent: { id: 'agent' }, callId: 'call_1' },
  );

  assert.equal('publish_warning' in value, false);
  assert.equal('missing' in value.nested, false);
  assert.deepEqual(value.changed_metrics, [{ name: 'total_loc', change: 'modified' }]);
  assert.equal(value.commit, null);
  assert.deepEqual(JSON.parse(JSON.stringify(value)), value);
});

test('holes and non-finite numbers become the values JSON can represent', async () => {
  const relock = relockOf(serviceReturning({ values: [1, undefined, Number.NaN, -0, Number.POSITIVE_INFINITY] }));

  const value = await relock.execute(
    { expected_baseline_id: 'bl_old', reason: 'reviewed the extractor fix' },
    { agent: { id: 'agent' }, callId: 'call_2' },
  );

  assert.deepEqual(value.values, [1, null, null, 0, null]);
  assert.deepEqual(JSON.parse(JSON.stringify(value)), value);
});
