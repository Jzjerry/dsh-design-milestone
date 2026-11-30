import test from 'node:test';
import assert from 'node:assert/strict';
import Chart from 'chart.js/auto';
import zoom from 'chartjs-plugin-zoom';
import { commitViewport, viewportGestures } from '../src/shared/plot-viewport.js';

const ticks = (view, min, max) => {
  const scale = { min, max };
  view.axis.afterBuildTicks(scale);
  return scale.ticks.map(({ value }) => view.tickLabel(value));
};

test('fractional commit windows keep only visible, integer hash ticks as they pan', () => {
  const labels = ['a', 'b', 'c', 'd', 'e', 'f'];
  const view = commitViewport(labels);
  assert.deepEqual(ticks(view, view.axis.min, view.axis.max), labels);
  assert.deepEqual(ticks(view, 0.6, 3.6), ['b', 'c', 'd']);
  assert.deepEqual(ticks(view, 1.1, 4.1), ['c', 'd', 'e']);
  assert.deepEqual(ticks(view, 4.5, 5.5), ['f']);
  assert.deepEqual(view.limits, { min: view.axis.min, max: view.axis.max, minRange: 1 });
});

test('singleton commit stays centered without fake ticks or a zero-width range', () => {
  const view = commitViewport(['one']);
  assert.deepEqual([view.axis.min, view.axis.max], [-0.5, 0.5]);
  assert.deepEqual(ticks(view, -0.5, 0.5), ['one']);
});

test('zoom, primary-button drag and reset on a Chart.js commit axis', (t) => {
  // BasicPlatform runs the real scales and plugin; only painting is a no-op.
  const doc = new EventTarget();
  const canvas = Object.assign(new EventTarget(), { width: 600, height: 300, ownerDocument: doc,
    style: { setProperty() {}, removeProperty() {} }, getBoundingClientRect: () => ({ left: 0, top: 0 }),
    getContext: () => ctx });
  const ctx = new Proxy({ canvas, measureText: () => ({ width: 25 }) }, { get: (obj, key) => obj[key] ?? (() => {}) });
  const view = commitViewport(['a', 'b', 'c', 'd', 'e', 'f']);
  let pans = 0;
  const chart = new Chart(canvas, { type: 'line', plugins: [zoom],
    data: { datasets: [{ data: [{ x: 0, y: 0 }, { x: 5, y: 10 }] }] },
    options: { responsive: false, animation: false, scales: { x: { ...view.axis, ticks: { callback: view.tickLabel } } },
      plugins: { zoom: viewportGestures({ x: view.limits }, () => pans++) } } });
  t.after(() => chart.destroy());
  const range = () => [chart.scales.x.min, chart.scales.x.max];
  const initial = range();
  chart.zoom(1.5);
  const [left, right] = range();
  assert.ok(left > initial[0] && right < initial[1]);
  function drag(button, dx) {
    for (const [target, type, x] of [[canvas, 'pointerdown', 300], [doc, 'pointermove', 300 + dx], [doc, 'pointerup', 300 + dx]]) {
      target.dispatchEvent(Object.assign(new Event(type), { pointerType: 'mouse', button, pointerId: 1, clientX: x, clientY: 120 }));
    }
  }
  drag(2, 40);
  drag(0, 2);
  assert.deepEqual(range(), [left, right]);
  drag(0, 40);
  assert.ok(chart.scales.x.min < left && chart.scales.x.max < right);
  assert.equal(pans, 1);
  assert.equal(zoom.beforeEvent(chart, { event: { type: 'click' } }), false);
  chart.resetZoom();
  assert.deepEqual(range(), initial);
  assert.equal(chart.isZoomedOrPanned(), false);
});
