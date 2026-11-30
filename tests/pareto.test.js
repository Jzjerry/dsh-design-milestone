import assert from 'node:assert/strict';
import test from 'node:test';
import { dominates, paretoFrontier } from '../src/shared/pareto.js';

const candidates = [
  { id: 'a', values: { lut: 100, fmax: 200 } },
  { id: 'b', values: { lut: 150, fmax: 250 } },
  { id: 'c', values: { lut: 200, fmax: 150 } },
  { id: 'd', values: { lut: 120, fmax: 260 } },
];

test('keeps non-dominated points for mixed goals', () => {
  const result = paretoFrontier(candidates, [
    { metric: 'lut', goal: 'minimize' },
    { metric: 'fmax', goal: 'maximize' },
  ]);
  // a(100, 200) and d(120, 260) are incomparable; b is dominated by d and c by a.
  assert.deepEqual([...result.frontier].sort(), ['a', 'd']);
  assert.deepEqual([...result.dominated].sort(), ['b', 'c']);
});

test('maximize is normalized in the same direction', () => {
  // Vectors are already normalized so that smaller is better.
  assert.equal(dominates([-3, -5], [-2, -5]), true);
  assert.equal(dominates([-2, -5], [-3, -5]), false);
});

test('missing objective values are excluded, not guessed', () => {
  const result = paretoFrontier(
    [
      { id: 'ok', values: { a: 1, b: 1 } },
      { id: 'sparse', values: { a: 1 } },
      { id: 'nullish', values: { a: 1, b: null } },
    ],
    [
      { metric: 'a', goal: 'minimize' },
      { metric: 'b', goal: 'minimize' },
    ],
  );
  assert.deepEqual(result.frontier, ['ok']);
  assert.deepEqual(result.excluded.map((entry) => entry.id).sort(), ['nullish', 'sparse']);
});

test('identical vectors are all frontier and ordered deterministically', () => {
  const result = paretoFrontier(
    [
      { id: 'z', values: { a: 1 } },
      { id: 'y', values: { a: 1 } },
    ],
    [{ metric: 'a', goal: 'minimize' }],
  );
  assert.deepEqual(result.frontier, ['y', 'z']);
  assert.deepEqual(result.dominated, []);
});
