import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { buildAnimScene } from '../src/shared/anim-scene.js';
import { createAnimRuntime } from '../src/shared/anim-runtime.js';
import { buildPalette, encodeGifBytes, sampleGifSchedule } from '../src/shared/anim-gif.js';
import { buildAnimHtml } from '../src/shared/anim-html.js';
import { exportFilename } from '../src/shared/anim-player.js';

function solidFrame(width, height, rgba, patch) {
  const buf = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < buf.length; i += 4) {
    buf[i] = rgba[0]; buf[i + 1] = rgba[1]; buf[i + 2] = rgba[2]; buf[i + 3] = 255;
  }
  if (patch) {
    for (let y = patch.y; y < patch.y + patch.h; y++) {
      for (let x = patch.x; x < patch.x + patch.w; x++) {
        const p = (y * width + x) * 4;
        buf[p] = patch.rgba[0]; buf[p + 1] = patch.rgba[1]; buf[p + 2] = patch.rgba[2]; buf[p + 3] = 255;
      }
    }
  }
  return buf;
}

test('encodeGifBytes produces valid GIF89a with seeded palette, loop block, dirty-rect cropping and clean trailer', () => {
  const w = 32, h = 24;
  const f0 = solidFrame(w, h, [4, 22, 13]);
  const f1 = solidFrame(w, h, [4, 22, 13], { x: 8, y: 6, w: 6, h: 6, rgba: [61, 255, 143] });
  const f2 = solidFrame(w, h, [4, 22, 13], { x: 8, y: 6, w: 6, h: 6, rgba: [61, 255, 143] }); // identical → merged!

  const { palette } = buildPalette([f0, f1], ['#04160d', '#3dff8f', '#ffc53d']);
  assert.deepEqual([...palette.slice(0, 9)], [4, 22, 13, 61, 255, 143, 255, 197, 61]);

  const bytes = encodeGifBytes({
    width: w,
    height: h,
    frames: [
      { rgba: f0, delayCs: 10 },
      { rgba: f1, delayCs: 8 },
      { rgba: f2, delayCs: 12 },
    ],
    seedColors: ['#04160d', '#3dff8f', '#ffc53d'],
  });

  // GIF89a header
  assert.equal(String.fromCharCode(...bytes.slice(0, 6)), 'GIF89a');
  // Logical screen width/height (little-endian)
  assert.equal(bytes[6] | (bytes[7] << 8), w);
  assert.equal(bytes[8] | (bytes[9] << 8), h);
  // NETSCAPE2.0 infinite loop application extension
  const rawStr = Buffer.from(bytes).toString('latin1');
  assert.ok(rawStr.includes('NETSCAPE2.0'));
  // Clean trailer byte
  assert.equal(bytes[bytes.length - 1], 0x3B);

  // Frame 1 + frame 2 were identical so only 2 GCE blocks (0x21 0xF9 0x04) should exist, with merged delay 20 cs.
  const gcePositions = [];
  for (let i = 781; i < bytes.length - 7; i++) {
    if (bytes[i] === 0x21 && bytes[i + 1] === 0xF9 && bytes[i + 2] === 0x04) gcePositions.push(i);
  }
  assert.equal(gcePositions.length, 2);
  const secondDelay = bytes[gcePositions[1] + 4] | (bytes[gcePositions[1] + 5] << 8);
  assert.equal(secondDelay, 20);
  // Dirty rect for frame 2 should be cropped to 6×6 at (8, 6)
  const imgDesc = gcePositions[1] + 8;
  assert.equal(bytes[imgDesc], 0x2C);
  assert.equal(bytes[imgDesc + 1] | (bytes[imgDesc + 2] << 8), 8);
  assert.equal(bytes[imgDesc + 3] | (bytes[imgDesc + 4] << 8), 6);
  assert.equal(bytes[imgDesc + 5] | (bytes[imgDesc + 6] << 8), 6);
  assert.equal(bytes[imgDesc + 7] | (bytes[imgDesc + 8] << 8), 6);
});

test('sampleGifSchedule produces compact variable-delay frames', () => {
  const runtime = createAnimRuntime();
  const points = [0, 1, 2, 3].map((i) => ({
    order: i,
    x: i,
    y: 100 - i * 15,
    record: { record_id: `r${i}`, commit: `111111${i}`, trust_level: 'VERIFIED', constraints_passed: true },
  }));
  const scene = buildAnimScene({
    project: 'Test',
    mode: 'line',
    skin: 'native',
    points,
    history: [0, 1, 2, 3],
    xMeta: { key: 'x' },
    yMeta: { key: 'y', goal: 'minimize' },
  });
  const tl = runtime.buildTimeline(scene, { captions: true });
  const sched = sampleGifSchedule(tl);
  assert.ok(sched.length >= 6 && sched.length <= 45);
  assert.ok(sched[sched.length - 1].delayCs >= 100, 'finale frame should hold cleanly');
});

test('buildAnimHtml escapes </script> safely and executes cleanly inside a fresh VM context', () => {
  const points = [0, 1, 2].map((i) => ({
    order: i,
    x: i,
    y: 50 - i * 10,
    record: {
      record_id: `r${i}`,
      commit: `cafeba${i}`,
      commit_message: `Try </script><img src=x onerror=alert(1)> step ${i}`,
      trust_level: 'VERIFIED',
      constraints_passed: true,
    },
  }));
  const scene = buildAnimScene({
    project: 'XSS </script> Test',
    mode: 'line',
    skin: 'paper',
    points,
    history: [0, 1, 2],
    xMeta: { key: 'x' },
    yMeta: { key: 'y', goal: 'minimize' },
    yTitle: 'Latency',
    yUnit: 'ms',
  });
  const html = buildAnimHtml(scene, { captions: true, width: 640, height: 400 });
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length, 1, 'escaped </script> inside JSON must never break out of the script tag');

  // Run the exported script in a fresh sandboxed VM to prove zero outer closure leaks!
  let draws = 0;
  const mockCtx = {
    save() {}, restore() {}, beginPath() {}, closePath() {}, clip() {},
    rect() {}, strokeRect() {}, fillRect() { draws++; },
    moveTo() {}, lineTo() {}, quadraticCurveTo() {}, arc() {},
    stroke() { draws++; }, fill() { draws++; },
    translate() {}, rotate() {}, setLineDash() {}, setTransform() {},
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    measureText: (s) => ({ width: String(s || '').length * 6 }),
    fillText() {},
  };
  const makeEl = () => ({
    width: 640, height: 400, value: '1', max: '100', checked: true, textContent: '', style: {},
    getContext: () => mockCtx,
    addEventListener() {},
    appendChild() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 640, height: 400 }),
  });
  const els = new Map(['c', 'tip', 'play', 'restart', 'scrub', 'time', 'speed', 'caps'].map((id) => [id, makeEl()]));
  const sandbox = {
    document: { getElementById: (id) => els.get(id), createElement: makeEl },
    window: { devicePixelRatio: 1, addEventListener() {} },
    requestAnimationFrame() {},
  };
  runInNewContext(scripts[0][1], sandbox);
  assert.ok(draws > 0, 'exported HTML script must render the initial animation frame without errors');
});

test('exportFilename sanitizes project and metric names cleanly', () => {
  assert.equal(
    exportFilename({ project: 'DSH Milestone / v1!', mode: 'scatter', yTitle: 'Largest file (LOC)', skin: 'lab' }, 'gif'),
    'milestone-dsh-milestone-v1-tradeoffs-largest-file-loc-lab.gif',
  );
});

test('minified client.js bundle keeps createAnimRuntime self-contained with zero closure leaks', async () => {
  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8');
  assert.ok(source.includes('<!doctype html>'), 'bundle includes standalone HTML exporter');
  assert.ok(source.includes('image/gif'), 'bundle includes GIF exporter');

  const marker = source.indexOf('"Segoe Print"');
  assert.ok(marker > 0, 'minified bundle contains createAnimRuntime');
  const fnStart = source.lastIndexOf('function ', marker);
  const fnEnd = source.indexOf('hitTestPoint:', marker);
  const closeBrace = source.indexOf('}}', fnEnd) + 2;
  const fnSrc = source.slice(fnStart, closeBrace);

  // Executing in an empty VM context proves esbuild left zero external closure references.
  const runtime = runInNewContext(`(${fnSrc})()`, {});
  assert.equal(typeof runtime.buildTimeline, 'function');
  assert.equal(typeof runtime.sampleTimeline, 'function');
  assert.equal(typeof runtime.renderAnimFrame, 'function');
  assert.equal(typeof runtime.hitTestPoint, 'function');
  const scene = {
    project: 'BundleCheck', mode: 'line', skin: 'lab', yTitle: 'Loc', yUnit: 'lines',
    xTicks: [], yTicks: [], labels: {},
    summary: { total: 2, startText: '100', bestText: '60', bestHash: 'bbbbbbb', netDeltaText: '−40', netDeltaTone: 'good', frontierCount: 0 },
    steps: [
      { nx: 0.1, ny: 0.2, xText: '0', yText: '100', hash: 'aaaaaaa', message: 'init', kind: 'plain', stale: false, deltaText: '', deltaTone: 'none', runningBestNy: 0.2, runningBestText: '100', bestStepSoFar: 0, frontierSteps: [], isBreakthrough: false },
      { nx: 0.9, ny: 0.8, xText: '1', yText: '60', hash: 'bbbbbbb', message: 'win', kind: 'plain', stale: false, deltaText: '−40', deltaTone: 'good', runningBestNy: 0.8, runningBestText: '60', bestStepSoFar: 1, frontierSteps: [], isBreakthrough: true },
    ],
  };
  const tl = runtime.buildTimeline(scene, { captions: true });
  let draws = 0;
  const ctx = {
    save() {}, restore() {}, beginPath() {}, closePath() {}, clip() {}, rect() {},
    strokeRect() { draws++; }, fillRect() { draws++; },
    moveTo() {}, lineTo() {}, quadraticCurveTo() {}, arc() {},
    stroke() { draws++; }, fill() { draws++; },
    translate() {}, rotate() {}, setLineDash() {}, setTransform() {},
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    measureText: (s) => ({ width: String(s || '').length * 6 }),
    fillText() {},
  };
  runtime.renderAnimFrame(ctx, scene, tl, tl.durationMs * 0.6, { width: 640, height: 400, captions: true });
  assert.ok(draws > 50, 'minified runtime renders full scene cleanly in empty VM');
});
