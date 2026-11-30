import assert from 'node:assert/strict';
import test from 'node:test';
import { axisOptions, zoomRange } from '../src/shared/chart-math.js';
import { overlayPlugin, withAlpha } from '../src/shared/plot-draw.js';
import { formatValue, metricText } from '../src/shared/plot-view.js';
import { translate } from '../src/shared/i18n.js';

test('axisOptions preserves metric optimization goals for trend and frontier overlays', () => {
  const options = axisOptions({
    metrics: [
      { name: 'max_file_loc', label: 'Largest file', unit: 'lines', goal: 'minimize' },
      { name: 'test_pass_rate', label: 'Test pass rate', unit: 'ratio', goal: 'maximize' },
      { name: 'total_loc', label: 'Total lines', unit: 'lines' },
    ],
  });
  assert.equal(options.y[0].goal, 'minimize');
  assert.equal(options.y[1].goal, 'maximize');
  assert.equal(options.y[2].goal, 'none');
});

test('formatValue and metricText keep readouts compact and localized', () => {
  assert.equal(formatValue(null), '—');
  assert.equal(formatValue(412), '412');
  assert.equal(formatValue(128.456), '128.5');
  assert.equal(formatValue(12.3456), '12.35');
  assert.equal(formatValue(0.9876), '0.988');
  const t = (key, params) => translate('zh-CN', key, params);
  t.language = 'zh-CN';
  assert.equal(metricText(t, 'metric', { key: 'max_file_loc', label: 'Largest file' }), '最大文件行数');
  assert.equal(metricText(t, 'unit', { key: 'lines', unit: 'lines' }), '行');
});

test('overlayPlugin draws graticule, step envelope, 2D frontier and selection marks across all three styles', () => {
  globalThis.document = { createElement: () => ({ getContext: () => ({ fillStyle: '#000' }) }) };
  assert.equal(withAlpha('#3df', 0.5), 'rgba(51,221,255,0.5)');
  assert.equal(withAlpha('#3dff8f', 0.4), 'rgba(61,255,143,0.4)');
  assert.equal(withAlpha('rgba(20, 40, 60, 0.5)', 0.5), 'rgba(20,40,60,0.25)');

  const pal = {
    ink: '#222222', muted: '#777777', grid: '#2a7a52', trace: '#3dff8f', point: '#3dff8f',
    accent: '#4176e6', accent2: '#ffc53d', cursor: '#ffffff', highlight: '#ffe14d',
    good: '#2f9e63', bad: '#c0392b', surface: '#ffffff', screen: '#03130b', glow: 6,
    font: 'sans-serif', mono: 'monospace', hand: 'cursive',
  };
  const points = [
    { x: 30, y: 120, skip: false },
    { x: 90, y: 80, skip: false },
    { x: 150, y: 95, skip: false },
    { x: 210, y: 50, skip: false },
  ];

  for (const skin of ['native', 'lab', 'paper']) {
    for (const mode of ['line', 'scatter']) {
      const texts = [];
      let strokes = 0, rects = 0;
      const ctx = {
        save() {}, restore() {}, beginPath() {}, closePath() {}, clip() {}, rect() {},
        strokeRect() { rects++; }, fillRect() {},
        moveTo() {}, lineTo() {}, arc() {}, stroke() { strokes++; }, fill() {},
        setLineDash() {}, measureText: (s) => ({ width: s.length * 6 }),
        fillText(s) { texts.push(s); },
        fillStyle: '#000', strokeStyle: '#000',
      };
      const chart = {
        ctx,
        chartArea: { left: 20, right: 300, top: 10, bottom: 170 },
        scales: { y: { getPixelForValue: (v) => 170 - v } },
        getDatasetMeta: () => ({ data: points }),
        options: {
          plugins: {
            msOverlay: {
              skin, pal, mode, path: [0, 1, 2, 3], showPath: false, step: true,
              best: [50, 90, 90, 120], bestIndex: mode === 'line' ? 3 : -1, frontier: [0, 1, 3],
              corner: { x: 'left', y: 'top' }, tail: [1, 2, 3], latest: 3, selected: 1,
              cornerText: '{arrow} better',
              labels: { best: mode === 'line' ? 'best 120' : '', latest: mode === 'line' ? '120' : '19fea98' },
            },
          },
        },
      };
      overlayPlugin.beforeDatasetsDraw(chart);
      overlayPlugin.afterDatasetsDraw(chart);
      assert.ok(strokes >= 3, `${skin}/${mode} should stroke path + overlays`);
      assert.ok(texts.includes('↖ better'), `${skin}/${mode} should draw ideal corner glyph`);
      if (skin === 'lab') assert.ok(rects >= 2, 'lab draws CRT graticule frame and cursor box');
    }
  }
});

test('zoomRange narrows around the anchor and clamps an anchor outside the view', () => {
  const inside = zoomRange(0, 100, 50, 0.5);
  assert.deepEqual([inside.min, inside.max], [25, 75]);
  const edge = zoomRange(0, 100, -40, 0.5);
  assert.deepEqual([edge.min, edge.max], [0, 50], 'an off-view wheel point anchors at the edge');
  assert.equal(zoomRange(0, 100, 50, 0), null, 'a non-positive factor is rejected');
  assert.equal(zoomRange(10, 10, 10, 0.5), null, 'a collapsed range is rejected');
});

test('zoomRange zooms in log space and stays positive', () => {
  const zoomed = zoomRange(1, 100, 10, 0.5, true);
  assert.ok(zoomed.min > 1 && zoomed.min < 10, `log min ${zoomed.min}`);
  assert.ok(zoomed.max > 10 && zoomed.max < 100, `log max ${zoomed.max}`);
  assert.ok(Math.abs(Math.log10(zoomed.max / zoomed.min) - Math.log10(100 / 1) / 2) < 1e-9, 'the log span halves');
  assert.equal(zoomRange(0, 100, 10, 0.5, true), null, 'a log axis must not include zero');
});

test('zoomRange bounds how far a view may travel from the data extent', () => {
  const domain = { min: 0, max: 100 };
  const wide = zoomRange(0, 100, 50, 100, false, domain);
  assert.ok(Math.abs(wide.max - wide.min - 1500) < 1e-6, 'out-zoom caps at 15x the data span');
  const tight = zoomRange(40, 60, 50, 1e-9, false, domain);
  assert.ok(tight.max - tight.min >= 0.2 - 1e-9, 'in-zoom keeps at least the minimum span');
  const unbounded = zoomRange(0, 100, 50, 2);
  assert.equal(Math.round(unbounded.max - unbounded.min), 200);
});
