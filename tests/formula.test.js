import assert from 'node:assert/strict';
import test from 'node:test';
import { compileAll, compileExpression, evaluateExpression } from '../src/host/formula.js';

const evaluate = (expression, values = {}) =>
  evaluateExpression(compileExpression(expression), (name) => values[name]);

test('respects operator precedence and parentheses', () => {
  assert.equal(evaluate('2 + 3 * 4'), 14);
  assert.equal(evaluate('(2 + 3) * 4'), 20);
  assert.equal(evaluate('2 ^ 3 ^ 2'), 512);
  assert.equal(evaluate('-2 ^ 2'), -4);
  assert.equal(evaluate('1000.0 / (4 - 0.15)', {}) - 0, 1000.0 / 3.85);
});

test('supports whitelisted functions and comparisons', () => {
  assert.equal(evaluate('max(1, 9, 4)'), 9);
  assert.equal(evaluate('sqrt(16)'), 4);
  assert.equal(evaluate('round(2.6)'), 3);
  assert.equal(evaluate('wns >= 0', { wns: 0.15 }), true);
  assert.equal(evaluate('wns >= 0', { wns: -0.1 }), false);
  assert.equal(evaluate('lut <= 50000 && wns >= 0', { lut: 1200, wns: 0.2 }), true);
});

test('returns null instead of throwing on domain errors', () => {
  assert.equal(evaluate('1 / 0'), null);
  assert.equal(evaluate('sqrt(-1)'), null);
  assert.equal(evaluate('missing + 1', {}), null);
});

test('rejects code-execution shapes', () => {
  for (const expression of [
    'constructor.constructor("return 1")()',
    'process.exit(1)',
    '"abc"',
    'this.x',
    'min(__proto__)',
    'foo(1)',
  ]) {
    assert.throws(() => compileExpression(expression), /Invalid expression/, expression);
  }
});

test('computes derived metrics in dependency order and detects cycles', () => {
  const derived = {
    fmax: { expr: '1000.0 / (period - wns)' },
    exec_us: { expr: 'cycles / fmax' },
  };
  const constraints = [{ id: 'timing', expr: 'wns >= 0', severity: 'hard' }];
  const compiled = compileAll(derived, constraints);
  assert.deepEqual(compiled.order, ['fmax', 'exec_us']);

  const values = { period: 4, wns: 0.15, cycles: 1000 };
  const result = {};
  const lookup = (name) => (Object.hasOwn(values, name) ? values[name] : result[name]);
  for (const name of compiled.order) {
    result[name] = evaluateExpression(compiled.compiled.get(name), lookup);
  }
  assert.ok(Math.abs(result.fmax - 259.74) < 0.01);
  assert.ok(Math.abs(result.exec_us - 3.85) < 0.01);

  assert.throws(
    () => compileAll({ a: { expr: 'b + 1' }, b: { expr: 'a + 1' } }, []),
    /Circular derived metric dependency/,
  );
});
