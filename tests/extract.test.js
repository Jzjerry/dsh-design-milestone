import assert from 'node:assert/strict';
import test from 'node:test';
import {
  coerceValue,
  extractWithCsv,
  extractWithRegex,
  parseCsv,
  queryJsonPath,
  runExtractor,
} from '../src/host/extract.js';

test('regex extractor reports the source line and matched text', () => {
  const text = ['header', '| Slice LUTs   | 14200 |', 'footer'].join('\n');
  const result = extractWithRegex(
    { type: 'regex', source_file: 'u.rpt', pattern: '\\|\\s*Slice LUTs\\s*\\|\\s*(\\d+)\\s*\\|', group: 1 },
    text,
  );
  assert.equal(result.raw, '14200');
  assert.equal(result.location.line, 2);
});

test('regex extractor fails loudly when nothing matches', () => {
  assert.throws(
    () => extractWithRegex({ type: 'regex', source_file: 'x', pattern: 'nope(\\d+)' }, 'text'),
    /did not match/,
  );
});

test('rejects nested-quantifier patterns', () => {
  assert.throws(
    () => extractWithRegex({ type: 'regex', source_file: 'x', pattern: '(a+)+b' }, 'aaaa'),
    /nested quantifier/,
  );
});

test('jsonpath reads nested objects and array indexes', () => {
  const document = { benchmark: { total_cycles: 10240, runs: [{ ipc: 1.18 }] } };
  assert.equal(queryJsonPath('$.benchmark.total_cycles', document), 10240);
  assert.equal(queryJsonPath("$.benchmark.runs[0].ipc", document), 1.18);
  assert.equal(queryJsonPath('$.benchmark.missing', document), undefined);
  assert.throws(() => queryJsonPath('$.benchmark[*]', document), /Wildcards/);
  assert.throws(() => queryJsonPath('benchmark.total', document), /must start with/);
});

test('csv extractor selects a row by column predicate', () => {
  const text = ['metric,value', 'LUT,14200', 'FF,8300'].join('\n');
  const rows = parseCsv(text);
  assert.equal(rows.length, 3);
  const result = extractWithCsv({ type: 'csv', source_file: 'x.csv', column: 'value', where: { metric: 'FF' } }, text);
  assert.equal(result.raw, '8300');
  assert.equal(result.location.line, 3);
});

test('csv extractor reports unknown columns', () => {
  assert.throws(
    () => extractWithCsv({ type: 'csv', source_file: 'x.csv', column: 'nope' }, 'a,b\n1,2'),
    /column 'nope' not found/,
  );
});

test('coercion is strict', () => {
  assert.equal(coerceValue('14200', 'int'), 14200);
  assert.equal(coerceValue('-0.15', 'float'), -0.15);
  assert.equal(coerceValue('1.2e-3', 'float'), 0.0012);
  assert.throws(() => coerceValue('12.5', 'int'), /integer/);
  assert.throws(() => coerceValue('abc', 'float'), /number/);
  assert.throws(() => coerceValue('NaN', 'float'), /number/);
});

test('runExtractor dispatches on type', () => {
  assert.equal(runExtractor({ type: 'jsonpath', source_file: 'j', path: '$.a' }, '{"a": 7}').raw, '7');
  assert.throws(() => runExtractor({ type: 'nope', source_file: 'j' }, '{}'), /Unsupported extractor/);
});
