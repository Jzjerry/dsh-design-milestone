import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { commitViewport } from '../src/shared/plot-viewport.js';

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

// The published bundle includes Chart.js and its zoom plugin; run the actual
// panel in a VM so a hosted clone needs neither node_modules nor a browser.
async function mountBundledChart(t) {
  const document = Object.assign(new EventTarget(), { createElement: () => ({}), body: {},
    defaultView: { MutationObserver: class { observe() {} disconnect() {} } } });
  class Canvas extends EventTarget {} // OffscreenCanvas selects Chart.js BasicPlatform.
  const canvas = Object.assign(new Canvas(), { width: 600, height: 300, ownerDocument: document,
    style: { setProperty() {}, removeProperty() {} }, getBoundingClientRect: () => ({ left: 0, top: 0 }),
    getContext: () => ctx });
  const ctx = new Proxy({ canvas, measureText: () => ({ width: 25 }) }, {
    get: (obj, key) => key === 'length' ? undefined : obj[key] ?? (() => {}),
  });
  let bundle;
  runInNewContext(await readFile(new URL('../client.js', import.meta.url), 'utf8'), {
    window: { __ModuleLoader__: { load: value => { bundle = value; } },
      getComputedStyle: () => ({ getPropertyValue: () => '', fontFamily: 'sans-serif' }) },
    document, OffscreenCanvas: Canvas, navigator: { userAgent: 'node' },
  });
  const records = Array.from({ length: 6 }, (_, i) => ({ record_id: `r${i}`, commit: `c${i}`,
    trust_level: 'VERIFIED', values: { throughput: i + 1 } }));
  const snapshot = { key: 'fixture#repo', data: { initialized: true, records, metrics: [{ name: 'throughput' }] } };
  const effects = [];
  const refs = [];
  let stage = 'panel';
  const React = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useState: value => [value === null && stage === 'panel' ? snapshot : typeof value === 'function' ? value() : value, () => {}],
    useRef: value => { const ref = { current: value }; refs.push(ref); return ref; },
    useEffect: effect => { if (stage === 'chart') effects.push(effect); },
    useLayoutEffect() {}, useCallback: callback => callback, useMemo: create => create(),
  };
  let Panel;
  bundle.factory(() => React).apply({ effect: callback => callback(), sidebarRightTabs: { register() {} },
    slots: { register({ name }, view) { if (name === 'sidebar.right.pane.tab') Panel = view; } } });
  const workspace = Panel({ sessionId: 'fixture' });
  stage = 'workspace';
  const view = workspace.type(workspace.props).children.find(node => node?.props?.className === 'ms-pane').children[0];
  const findCanvas = (node) => node?.type === 'canvas' ? node : node?.children?.map(findCanvas).find(Boolean);
  stage = 'chart';
  findCanvas(view.type(view.props)).props.ref.current = canvas;
  for (const effect of effects) {
    const cleanup = effect();
    if (typeof cleanup === 'function') t.after(cleanup);
  }
  const chart = refs.find(ref => typeof ref.current?.resetZoom === 'function')?.current;
  assert.ok(chart, 'bundled panel mounted a Chart.js instance');
  return { chart, canvas, document };
}

test('shipped Chart.js supports zoom, primary-button drag and reset on the commit axis', async (t) => {
  const { chart, canvas, document: doc } = await mountBundledChart(t);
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
  assert.equal(chart.notifyPlugins('beforeEvent', { event: { type: 'click' }, cancelable: true }), false);
  chart.resetZoom();
  assert.deepEqual(range(), initial);
  assert.equal(chart.isZoomedOrPanned(), false);
});
