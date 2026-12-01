import assert from 'node:assert/strict';
import test from 'node:test';
import { axisOptions } from '../src/shared/chart-math.js';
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

  for (const skin of ['native', 'lab', 'paper', 'market']) {
    for (const mode of ['line', 'scatter']) {
      const texts = [];
      let strokes = 0, rects = 0, fills = 0;
      const ctx = {
        save() {}, restore() {}, beginPath() {}, closePath() {}, clip() {}, rect() {},
        strokeRect() { rects++; }, fillRect() { fills++; },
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
              candles: [
                { open: 50, close: 50, high: 50, low: 50, tone: 'flat' },
                { open: 50, close: 90, high: 95, low: 50, tone: 'good' },
                { open: 90, close: 75, high: 90, low: 70, tone: 'bad' },
                { open: 75, close: 120, high: 120, low: 75, tone: 'good' },
              ],
              volumes: [0.2, 0.8, 0.5, 1.0],
              ma: [null, 70, 71.7, 95],
              kinds: ['plain', 'plain', 'tainted', 'fail'],
              stale: [false, false, false, false],
              showVolume: true,
              showMa: true,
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
      if (skin === 'market' && mode === 'line') assert.ok(fills >= 4, 'market draws candlestick bodies, volume and price tag');
    }
  }
});
