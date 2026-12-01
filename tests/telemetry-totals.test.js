import test from 'node:test';
import assert from 'node:assert/strict';
import { withTelemetryTotals } from '../src/shared/telemetry-totals.js';
import { TELEMETRY_AXES, buildSeries, buildScatter } from '../src/shared/chart-math.js';

const row = (session_id, turns, tokens, elapsed_ms, y = 1) => ({
  session_id, telemetry: { turns, tokens, elapsed_ms }, values: { y },
});
const rows = [row('A', 2, 12, 120000), row('B', 1, 8, 60000, null),
  row('A', 4, 20, 180000), row('A', 1, undefined, 120000), row('B', 1, 9, 60000)];

test('interleaved Session counters accumulate only new work, field by field', () => {
  const totals = withTelemetryTotals(rows).map(r => r.cumulative_telemetry);
  assert.deepEqual(totals.map(t => t.turns), [2, 3, 5, 5, 5]);
  assert.deepEqual(totals.map(t => t.tokens), [12, 20, 28, undefined, 29]);
  assert.deepEqual(totals.map(t => t.elapsed_ms), [120000, 180000, 240000, 240000, 240000]);
  assert.equal(rows[0].cumulative_telemetry, undefined);
});

test('steps accumulate across sessions without treating missing counters as zero', () => {
  const stepsAxis = TELEMETRY_AXES.find(axis => axis.field === 'steps');
  const stepRows = rows.map((record, i) => ({ ...record, telemetry: { ...record.telemetry, steps: [3, 2, 6, undefined, 4][i] } }));
  assert.deepEqual(withTelemetryTotals(stepRows).map(r => r.cumulative_telemetry.steps), [3, 5, 8, undefined, 10]);
  for (const build of [buildSeries, buildScatter]) {
    assert.deepEqual(build(stepRows, stepsAxis, { key: 'y' }).map(p => p.x), [3, 8, 10]);
  }
});

test('both charts retain earlier and unplottable contributions in the displayed points', () => {
  for (const build of [buildSeries, buildScatter]) {
    const values = (rows, axis) => build(rows, axis, { key:'y' }).map(p => p.x);
    assert.deepEqual(values(rows, TELEMETRY_AXES[0]), [2, 5, 5, 5]);
    assert.deepEqual(values(rows, TELEMETRY_AXES[1]), [12, 28, 29]);
    assert.deepEqual(values(withTelemetryTotals(rows).slice(2), TELEMETRY_AXES[2]), [4, 4, 4]);
    assert.deepEqual(values(rows.filter(r => r.session_id === 'A'), TELEMETRY_AXES[0]), [2, 4, 4]);
  }
});
