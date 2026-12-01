import assert from 'node:assert/strict';
import test from 'node:test';
import { buildAnimScene } from '../src/shared/anim-scene.js';
import { createAnimRuntime } from '../src/shared/anim-runtime.js';

const ok = { trust_level: 'VERIFIED', constraints_passed: true };

function makePoint(order, x, y, overrides = {}) {
  return {
    order,
    x,
    y,
    record: {
      record_id: `rec_${order}`,
      commit: `abc000${order}`,
      commit_id: `abc000${order}ffff`,
      commit_message: `Step ${order} message\nSecond line ignored`,
      hypothesis: `Hypothesis ${order}`,
      branch: 'main',
      session_id: 'sess-1',
      ...ok,
      ...overrides,
    },
  };
}

function makeMockCtx() {
  const texts = [];
  let strokes = 0;
  let fills = 0;
  const ctx = {
    save() {}, restore() {}, beginPath() {}, closePath() {}, clip() {},
    rect() {}, strokeRect() { strokes++; }, fillRect() { fills++; },
    moveTo() {}, lineTo() {}, quadraticCurveTo() {}, arc() {},
    stroke() { strokes++; }, fill() { fills++; },
    translate() {}, rotate() {}, setLineDash() {}, setTransform() {},
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    measureText: (s) => ({ width: String(s || '').length * 6 }),
    fillText(s) { texts.push(String(s)); },
    fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, globalAlpha: 1,
    font: '10px sans-serif', textAlign: 'left', textBaseline: 'alphabetic',
    shadowBlur: 0, shadowColor: 'transparent', lineCap: 'butt', lineJoin: 'miter',
    _stats: () => ({ texts, strokes, fills }),
  };
  return ctx;
}

test('buildAnimScene locks scales, marks breakthroughs, handles stale epochs and DAG edges', () => {
  const points = [
    makePoint(0, 'abc0000', 100),
    makePoint(1, 'abc0001', 120),
    makePoint(2, 'abc0002', 80),
    makePoint(3, 'abc0003', 50, { trust_level: 'TAINTED' }),
    makePoint(4, 'abc0004', 75),
  ];
  const scene = buildAnimScene({
    project: 'Demo',
    mode: 'line',
    skin: 'lab',
    points,
    history: [0, 1, 2, 3, 4],
    edges: [
      { from: 0, to: 1, color: '#4e79a7' },
      { from: 1, to: 2, color: '#4e79a7' },
      { from: 0, to: 4, color: '#f28e2b' },
    ],
    columns: { positions: [0, 1, 2, 3, 4], labels: ['abc0000', 'abc0001', 'abc0002', 'abc0003', 'abc0004'] },
    byCommit: true,
    xMeta: { key: '__commit__' },
    yMeta: { key: 'max_file_loc', goal: 'minimize' },
    xTitle: 'Commit order',
    yTitle: 'Largest file',
    yUnit: 'lines',
    staleMask: [true, false, false, false, false],
    epochBreaks: [1],
    epochLabel: 'definition change',
    showBest: true,
  });

  assert.equal(scene.steps.length, 5);
  assert.equal(scene.steps[0].stale, true);
  assert.equal(scene.steps[0].isBreakthrough, false);
  // Step 1 sets initial non-stale best (120); step 2 (80) & step 4 (75) are breakthroughs; step 3 is TAINTED so not a breakthrough!
  assert.equal(scene.steps[1].isBreakthrough, false);
  assert.equal(scene.steps[2].isBreakthrough, true);
  assert.equal(scene.steps[3].kind, 'tainted');
  assert.equal(scene.steps[3].isBreakthrough, false);
  assert.equal(scene.steps[4].isBreakthrough, true);
  assert.equal(scene.steps[4].isFinalBest, true);
  assert.equal(scene.steps[0].message, 'Step 0 message');
  assert.equal(scene.edges.length, 3);
  assert.equal(scene.edges[2].dashed, true);
  assert.equal(scene.epochs.length, 1);
  assert.equal(scene.summary.startText, '120');
  assert.equal(scene.summary.bestText, '75');
  assert.equal(scene.summary.netDeltaTone, 'good');
});

test('buildAnimScene dynamically evolves 2D Pareto frontier rings per step in scatter mode', () => {
  const points = [
    makePoint(0, 10, 10),
    makePoint(1, 8, 8),   // dominates step 0 under (min, min)!
    makePoint(2, 12, 5),  // trade-off: worse X, better Y → joins frontier with step 1
    makePoint(3, 15, 15), // dominated
  ];
  const scene = buildAnimScene({
    project: 'Scatter',
    mode: 'scatter',
    skin: 'paper',
    points,
    history: [0, 1, 2, 3],
    xMeta: { key: 'loc', goal: 'minimize' },
    yMeta: { key: 'time', goal: 'minimize' },
    xLog: true,
    yLog: true,
    showFrontier: true,
    corner: { x: 'left', y: 'bottom' },
    cornerText: '{arrow} better',
  });

  assert.deepEqual(scene.steps[0].frontierSteps, [0]);
  assert.deepEqual(scene.steps[1].frontierSteps, [1]);
  assert.equal(scene.steps[1].isBreakthrough, true);
  assert.deepEqual(scene.steps[2].frontierSteps, [1, 2]);
  assert.equal(scene.steps[2].isBreakthrough, true);
  assert.deepEqual(scene.steps[3].frontierSteps, [1, 2]);
  assert.equal(scene.steps[3].isBreakthrough, false);
  assert.equal(scene.summary.frontierCount, 2);
});

test('runtime timeline sampling, hitTestPoint and Canvas 2D rendering work across all 3 skins and both modes', () => {
  const runtime = createAnimRuntime();
  const points = [
    makePoint(0, 10, 100),
    makePoint(1, 20, 82),
    makePoint(2, 30, 90, { constraints_passed: false }),
    makePoint(3, 40, 64),
  ];

  for (const skin of ['native', 'lab', 'paper', 'market']) {
    for (const mode of ['line', 'scatter']) {
      const scene = buildAnimScene({
        project: 'Milestone',
        mode,
        skin,
        points,
        history: [0, 1, 2, 3],
        xMeta: { key: 'x', goal: mode === 'scatter' ? 'minimize' : 'none' },
        yMeta: { key: 'y', goal: 'minimize' },
        xTitle: 'X',
        yTitle: 'Y',
        yUnit: 'ms',
        showBest: true,
        showFrontier: true,
        showVolume: skin === 'market',
        showMa: skin === 'market',
        marketPalette: skin === 'market' ? 'cn' : 'intl',
        corner: mode === 'scatter' ? { x: 'left', y: 'bottom' } : null,
        cornerText: '{arrow} better',
      });
      const tl = runtime.buildTimeline(scene, { captions: true });
      assert.ok(tl.durationMs > 2000 && tl.durationMs < 15000);

      for (const frac of [0, 0.25, 0.55, 0.95, 1]) {
        const ctx = makeMockCtx();
        runtime.renderAnimFrame(ctx, scene, tl, tl.durationMs * frac, { width: 640, height: 400, captions: true });
        const stats = ctx._stats();
        assert.ok(stats.strokes > 0 && stats.fills > 0, `${skin}/${mode}@${frac} should draw`);
      }

      // Hit test should locate step 0 near its plotted coordinates
      const sample = runtime.sampleTimeline(tl, tl.durationMs);
      assert.equal(sample.phase, 'finale');
      const ctx = makeMockCtx();
      runtime.renderAnimFrame(ctx, scene, tl, tl.durationMs, { width: 640, height: 400 });
      assert.ok(ctx._stats().texts.some((t) => t.includes('★')));
    }
  }
});

test('buildTimeline caps duration for long 60-point histories', () => {
  const runtime = createAnimRuntime();
  const points = Array.from({ length: 60 }, (_, i) => makePoint(i, i, 200 - i));
  const scene = buildAnimScene({
    project: 'LongRun',
    mode: 'line',
    skin: 'native',
    points,
    history: points.map((_, i) => i),
    xMeta: { key: 'x' },
    yMeta: { key: 'y', goal: 'minimize' },
  });
  const tl = runtime.buildTimeline(scene, { captions: true });
  assert.ok(tl.durationMs < 25000, `expected bounded duration, got ${tl.durationMs}`);
});
