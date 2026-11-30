import assert from 'node:assert/strict';
import test from 'node:test';
import { observeChartTheme, scatterLinks } from '../src/shared/chart-presentation.js';

test('scatter arrows follow original indices within identified sessions, never across sessions', () => {
  const points = ['a', 'b', undefined, 'b', 'a', ''].map((session_id, i) => ({ record: { session_id, branch: `b${i}` } }));
  assert.deepEqual(scatterLinks(points, branch => branch), [
    { from: 1, to: 3, color: 'b3' }, { from: 0, to: 4, color: 'b4' },
  ]);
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
