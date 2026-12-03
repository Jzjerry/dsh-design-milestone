import assert from 'node:assert/strict';
import test from 'node:test';
import { branchColor, branchEdges, changeOf, changeText, commitColumns, comparableDelta, cueDuration, formatFactor, metricEpochs, observeChartTheme, relativeText, sessionColor, topoOrder, trajectoryLinks } from '../src/shared/chart-presentation.js';

test('a parent is plotted before its children whatever the input order is', () => {
  const mk = (id, parents, branch = 'main') => ({ record: { commit_id: id, parents, branch, committed_at: '2026-01-01T00:00:00Z' } });
  // The child arrives before its parent, which a time-sorted list can produce.
  const points = [mk('m1', ['c1']), mk('c1', []), mk('b1', ['c1'], 'feature')];
  const ordered = topoOrder(points).map((point) => point.record.commit_id);
  assert.equal(ordered[0], 'c1');
  assert.ok(ordered.indexOf('c1') < ordered.indexOf('m1'));
  assert.ok(ordered.indexOf('c1') < ordered.indexOf('b1'));
});

test('branches are drawn as one edge per parent, coloured by branch', () => {
  const mk = (id, parents, branch) => ({ record: { commit_id: id, parents, branch } });
  const points = [mk('c1', [], 'main'), mk('b1', ['c1'], 'feature'), mk('m1', ['c1'], 'main')];
  const edges = branchEdges(points);
  assert.deepEqual(edges.map((edge) => [edge.from, edge.to, edge.branch]), [[0, 1, 'feature'], [0, 2, 'main']]);
  assert.notEqual(branchColor('main'), branchColor('feature'));
  assert.equal(branchColor('main'), branchColor('main'));
});

test('a shallow history still links through the previous point on its branch', () => {
  const mk = (id, parents, branch) => ({ record: { commit_id: id, parents, branch } });
  // The real parent of s2 is not plotted (shallow clone).
  const points = [mk('m1', [], 'main'), mk('s2', ['missing'], 'side')];
  const edges = branchEdges(points);
  assert.deepEqual(edges.map((edge) => [edge.from, edge.to]), [[0, 1]]);
});

test('a changed definition splits the series while an unchanged metric stays whole', () => {
  const epochs = [
    { baseline_id: 'b1', metric_hashes: { speed: 'h1', size: 's1' } },
    { baseline_id: 'b2', metric_hashes: { speed: 'h2', size: 's1' } },
  ];
  const points = [{ record: { baseline_id: 'b1' } }, { record: { baseline_id: 'b1' } }, { record: { baseline_id: 'b2' } }];

  const speed = metricEpochs(points, epochs, 'speed');
  assert.deepEqual(speed.boundaries, [2]);
  assert.deepEqual(speed.stale, [true, true, false]);

  const size = metricEpochs(points, epochs, 'size');
  assert.deepEqual(size.boundaries, []);
  assert.deepEqual(size.stale, [false, false, false]);
});

test('a derived metric is recomputed, so it never splits by definition', () => {
  const epochs = [
    { baseline_id: 'b1', metric_hashes: { ratio: 'r1' } },
    { baseline_id: 'b2', metric_hashes: { ratio: 'r2' } },
  ];
  const points = [{ record: { baseline_id: 'b1' } }, { record: { baseline_id: 'b2' } }];
  const state = metricEpochs(points, epochs, 'ratio', { derived: true });
  assert.deepEqual(state.boundaries, []);
  assert.deepEqual(state.stale, [false, false]);
});

test('an unknown definition never merges silently into the current segment', () => {
  const points = [{ record: { baseline_id: 'legacy' } }, { record: { baseline_id: 'b2' } }];
  const state = metricEpochs(points, [{ baseline_id: 'b2', metric_hashes: { speed: 'h2' } }], 'speed');
  assert.deepEqual(state.boundaries, [1]);
  assert.deepEqual(state.stale, [true, false]);
});

test('arrows use history order, preserve hit indices and change colour across sessions', () => {
  const p = (order, session_id) => ({ order, record: { session_id } });
  // Sorted by metric X, not by history: A → B → A must never add a direct A → A edge.
  const points = [p(12, 'A'), p(3, 'A'), p(7, 'B'), p(20, null)];
  const a = sessionColor('A'), b = sessionColor('B'), unknown = sessionColor(null);
  assert.notEqual(a, b);
  assert.deepEqual(trajectoryLinks(points), [
    {from:1, to:2, fromColor:a, toColor:b}, {from:2, to:0, fromColor:b, toColor:a}, {from:0, to:3, fromColor:a, toColor:unknown},
  ]);
  assert.deepEqual(trajectoryLinks([points[2],points[0]]), [{from:0,to:1,fromColor:b,toColor:a}]);
  assert.deepEqual(trajectoryLinks([points[0]]), []);
});

test('commit columns are equidistant and shared by hash across sessions, never by short prefix', () => {
  const p = (commit, session_id) => ({ record: { commit, session_id } });
  const points = [p('abcdef0123', 'A'), p('1234567890', 'B'), p('abcdef0456', 'B'), p('abcdef0123', 'C')];
  assert.deepEqual(commitColumns(points), {
    positions:[0,1,2,0], labels:['abcdef01','1234567','abcdef04'],
  });
  const missing = commitColumns([p(null, 'A'),p(null,'B')]);
  assert.deepEqual(missing.positions,[0,1]);
  assert.equal(new Set(missing.labels).size,2);
});

test('readout compares only the preceding eligible run, not the nearest plotted point', () => {
  const make = (record_id, v, overrides = {}) => ({ record_id, evaluated_at:'2026-01-01T00:00:10Z', baseline_id:'base', schema_hash:'spec', session_id:'a', branch:'main', trust_level:'VERIFIED', constraints_passed:true, values:{speed:v}, ...overrides });
  const prior = make('prior', 0,{evaluated_at:'2026-01-01T00:00:20Z'}), chosen = make('selected', -3,{evaluated_at:'2026-01-01T00:00:30Z'});
  const rows = [make('older',5),prior,make('other',100,{session_id:'b'}),make('fork',20,{branch:'dev'}),
    make('tainted',1,{trust_level:'TAINTED'}),make('bad',1,{constraints_passed:false}),make('notNumber','2'),
    make('differentBaseline',5,{baseline_id:'other'}),chosen,make('later',99)];
  assert.deepEqual(comparableDelta(rows.toReversed(),chosen,'speed'), {delta:-3,record:prior});
  assert.equal(comparableDelta([...rows,{...prior,record_id:'ambiguous'}],chosen,'speed'),null);
  assert.equal(comparableDelta([{...prior,schema_hash:'old'},chosen],chosen,'speed'),null);
  for (const overrides of [{branch:null},{session_id:null},{baseline_id:null},{schema_hash:null},{evaluated_at:null},{constraints_passed:false},{trust_level:'ARTIFACT'}])
    assert.equal(comparableDelta(rows,{...chosen,...overrides},'speed'),null);
  assert.equal(comparableDelta(rows,rows[0],'speed'),null);
  assert.equal(comparableDelta(rows,chosen,'missing'),null);
});

test('only a strictly newer user cue can animate; polling, mount, reduced and disabled stay still', () => {
  for (const motion of ['light','vivid']) {
    assert.equal(cueDuration(0,0,motion,false),0);
    assert.equal(cueDuration(5,5,motion,false),0);
    assert.equal(cueDuration(5,4,motion,false),0);
    assert.equal(cueDuration(5,6,motion,true),0);
  }
  assert.equal(cueDuration(5,6,'off',false),0);
  assert.ok(cueDuration(5,6,'vivid',false)>cueDuration(5,6,'light',false));
});

test('theme redraw subscription covers dark mode and custom tokens, releases observer', () => {
  const body = {};
  let notify, released = false, redraws = 0;
  class MutationObserver {
    constructor(callback) { notify = callback; }
    observe(target, options) {
      assert.equal(target, body);
      assert.deepEqual(options, { attributes: true, attributeFilter: ['data-ds-dark-theme', 'style'] });
    }
    disconnect() { released = true; }
  }
  const dispose = observeChartTheme({ body, defaultView: { MutationObserver } }, () => redraws++);
  notify();
  assert.equal(redraws, 1);
  dispose();
  assert.equal(released, true);
});

import { bestSoFar, buildCandles, buildVolumes, deltaTone, eligibleRecord, formatPercent, frontier2d, idealCorner, movingAverage, sessionSwatch, SESSION_SWATCHES } from '../src/shared/chart-presentation.js';

const ok = { trust_level: 'VERIFIED', constraints_passed: true };
const pt = (order, x, y, record = ok) => ({ order, x, y, record });

test('best-so-far follows history order, honours the goal and skips untrusted runs', () => {
  const points = [pt(0, 0, 10), pt(2, 2, 7), pt(1, 1, 4, { trust_level: 'TAINTED', constraints_passed: true }), pt(3, 3, 9), pt(4, 4, 6, { ...ok, constraints_passed: false })];
  assert.deepEqual(bestSoFar(points, 'minimize'), { series: [10, 7, 10, 7, 7], best: 1 });
  assert.deepEqual(bestSoFar(points, 'maximize').series, [10, 10, 10, 10, 10]);
  assert.deepEqual(bestSoFar(points, 'none'), { series: [null, null, null, null, null], best: -1 });
  assert.equal(eligibleRecord({ trust_level: 'ARTIFACT', constraints_passed: true }), true);
});

test('2-D frontier uses the plotted axes and goals, sorted by X, deduplicated', () => {
  const points = [pt(0, 1, 1), pt(1, 2, 3), pt(2, 3, 2), pt(3, 4, 4), pt(4, 4, 4), pt(5, 0, 9, { trust_level: 'TAINTED' })];
  assert.deepEqual(frontier2d(points, 'maximize', 'maximize'), [3]);
  assert.deepEqual(frontier2d(points, 'minimize', 'minimize'), [0]);
  assert.deepEqual(frontier2d(points, 'minimize', 'maximize'), [0, 1, 3]);
  assert.deepEqual(frontier2d(points, 'none', 'maximize'), []);
});

test('delta tone and ideal corner follow the optimisation direction', () => {
  assert.equal(deltaTone(-2, 'minimize'), 'good');
  assert.equal(deltaTone(-2, 'maximize'), 'bad');
  assert.equal(deltaTone(0, 'maximize'), 'flat');
  assert.equal(deltaTone(3, 'none'), 'neutral');
  assert.equal(deltaTone(null, 'minimize'), 'none');
  assert.deepEqual(idealCorner('minimize', 'maximize'), { x: 'left', y: 'top' });
  assert.equal(idealCorner('none', 'maximize'), null);
  assert.ok(SESSION_SWATCHES.includes(sessionSwatch('abc')));
  assert.equal(sessionSwatch('abc'), sessionSwatch('abc'));
});

test('derived metric splits when a raw dependency changes, and overlays skip stale epochs', () => {
  const epochs = [
    { baseline_id: 'b1', metric_hashes: { raw_a: 'a1', raw_b: 'b1', ratio: 'r1' } },
    { baseline_id: 'b2', metric_hashes: { raw_a: 'a2', raw_b: 'b1', ratio: 'r1' } },
    { baseline_id: 'b3', metric_hashes: { raw_a: 'a2', raw_b: 'b1', ratio: 'r2' } },
  ];
  const points = [
    { order: 0, x: 1, y: 1, record: { ...ok, baseline_id: 'b1' } },
    { order: 1, x: 5, y: 5, record: { ...ok, baseline_id: 'b2' } },
    { order: 2, x: 4, y: 6, record: { ...ok, baseline_id: 'b3' } },
  ];
  const derivedState = metricEpochs(points, epochs, 'ratio', { derived: true, rawDeps: ['raw_a', 'raw_b'] });
  assert.deepEqual(derivedState.boundaries, [1]);
  assert.deepEqual(derivedState.stale, [true, false, false]);

  // Point 0 has smaller values (1, 1), which would dominate (5, 5) and (4, 6) if stale epochs leaked in!
  assert.deepEqual(bestSoFar(points, 'minimize', derivedState.stale), { series: [null, 5, 5], best: 1 });
  assert.deepEqual(frontier2d(points, 'minimize', 'minimize', derivedState.stale), [2, 1]);

  // Comparable delta works across b2 -> b3 because rawDeps are unchanged, but refuses b1 -> b2!
  const mkRow = (id, t, baseline_id, ratio) => ({
    record_id: id,
    evaluated_at: t,
    baseline_id,
    schema_hash: baseline_id,
    session_id: 's1',
    branch: 'main',
    trust_level: 'VERIFIED',
    constraints_passed: true,
    values: { ratio },
  });
  const r1 = mkRow('r1', '2026-01-01T00:00:01Z', 'b1', 1);
  const r2 = mkRow('r2', '2026-01-01T00:00:02Z', 'b2', 5);
  const r3 = mkRow('r3', '2026-01-01T00:00:03Z', 'b3', 4);
  const opts = { epochs, derived: true, rawDeps: ['raw_a', 'raw_b'] };
  assert.equal(comparableDelta([r1, r2, r3], r2, 'ratio', opts), null);
  assert.deepEqual(comparableDelta([r1, r2, r3], r3, 'ratio', opts), { delta: -1, record: r2 });
});

test('repeated evaluations on the same commit chain sequentially and feed child commits', () => {
  const mk = (record_id, commit_id, parents, evaluated_at, branch = 'main') => ({
    record: { record_id, commit_id, parents, evaluated_at, branch },
  });
  const ordered = topoOrder([
    mk('c2_r1', 'c2', ['c1'], '2026-01-01T00:00:03Z'),
    mk('c1_r2', 'c1', [], '2026-01-01T00:00:02Z'),
    mk('c1_r1', 'c1', [], '2026-01-01T00:00:01Z'),
  ]);
  assert.deepEqual(ordered.map((p) => p.record.record_id), ['c1_r1', 'c1_r2', 'c2_r1']);
  assert.deepEqual(branchEdges(ordered).map((e) => [e.from, e.to]), [[0, 1], [1, 2]]);
});

test('buildCandles derives DAG-aware OHLC bars, intra-commit wicks, epoch resets and goal-aligned tones', () => {
  const mk = (order, y, commit_id, extra = {}) => ({ order, x: order, y, record: { commit_id, ...ok, ...extra } });
  const points = [
    mk(0, 100, 'c0', { telemetry: { tokens: 1000 } }),
    mk(1, 80, 'c1', { telemetry: { tokens: 2500 } }),   // improved (minimize) → bull
    mk(2, 95, 'c1', { telemetry: { tokens: 3000 } }),   // sibling on c1 → creates wick [80..95]
    mk(3, 120, 'c2', { telemetry: { tokens: 4500 } }),  // epoch break resets open = close = 120 (Doji)
    mk(4, 90, 'c3', { telemetry: { tokens: 5000 } }),   // branches from c2: 120 → 90 (-25%)
  ];
  const candles = buildCandles(points, {
    byCommit: true,
    edges: [{ from: 0, to: 1 }, { from: 1, to: 2 }, { from: 2, to: 3 }, { from: 3, to: 4 }],
    goal: 'minimize',
    epochBreaks: [3],
    staleMask: [true, true, true, false, false],
  });
  assert.equal(candles[0].open, 100);
  assert.equal(candles[0].tone, 'flat');
  assert.equal(candles[1].open, 100);
  assert.equal(candles[1].close, 80);
  assert.equal(candles[1].high, 100);
  assert.equal(candles[1].low, 80);
  assert.equal(candles[1].tone, 'good');
  assert.equal(formatPercent(candles[1].pct), '−20.0%');
  assert.equal(candles[2].low, 80); // intra-commit sibling wick
  assert.equal(candles[3].open, 120); // epoch cut resets open to close
  assert.equal(candles[3].tone, 'flat');
  assert.equal(candles[4].open, 120);
  assert.equal(candles[4].close, 90);
  assert.equal(candles[4].tone, 'good');
  assert.equal(formatPercent(candles[4].pct), '−25.0%');

  const vols = buildVolumes(points, candles);
  assert.equal(vols.length, 5);
  assert.ok(vols.every((v) => v > 0 && v <= 1));

  const ma = movingAverage(points, 3, [true, true, true, false, false]);
  assert.deepEqual(ma, [null, null, null, null, 105]);
});

test('a relative change carries the percentage and, against a positive base, the multiple', () => {
  const up = changeOf(120, 1080);
  assert.equal(up.percent, (120 / 1080) * 100);
  assert.equal(up.factor, 1 + 120 / 1080);
  assert.equal(relativeText(up), '+11.1% · ×1.11');

  // A negative reference keeps the sign of the movement: −10 → −4 is growth.
  const grown = changeOf(6, -10);
  assert.equal(grown.percent, 60);
  assert.equal(grown.factor, null);
  assert.equal(relativeText(grown), '+60.0%');
});

test('a zero or unknown reference reports only the absolute change', () => {
  for (const base of [0, null, undefined, Number.NaN, '10']) {
    assert.deepEqual(changeOf(5, base), { delta: 5, percent: null, factor: null });
    assert.equal(relativeText(changeOf(5, base)), '');
    assert.equal(changeText(5, base), '');
  }
  assert.equal(changeOf(Number.NaN, 10), null);
  assert.equal(changeOf(undefined, 10), null);
});

test('the multiple is written compactly and refuses ratios that cannot be read', () => {
  assert.equal(formatFactor(1), '×1');
  assert.equal(formatFactor(1.1), '×1.1');
  assert.equal(formatFactor(1.126), '×1.13');
  assert.equal(formatFactor(0.5), '×0.5');
  assert.equal(formatFactor(12.34), '×12.3');
  assert.equal(formatFactor(1234), '×1234');
  assert.equal(formatFactor(100), '×100');
  for (const bad of [0, -1, null, undefined, Number.NaN]) assert.equal(formatFactor(bad), '');
});

test('a complete change phrase keeps the sign and both relative forms', () => {
  assert.equal(changeText(120, 1080), '+120 · +11.1% · ×1.11');
  assert.equal(changeText(-120, 1080), '−120 · −11.1% · ×0.89');
});
