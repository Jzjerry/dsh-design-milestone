import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSchema, metricCatalog, validateSchema } from '../src/host/schema.js';

const definition = {
  eval_pipeline: { executable: 'node', args: ['scripts/eval.mjs'], timeout_sec: 60 },
  raw_metrics: {
    total_loc: {
      label: 'Total lines',
      unit: 'lines',
      goal: 'none',
      extractor: { source_file: 'report.json', type: 'jsonpath', path: '$.loc', dtype: 'int' },
    },
  },
  derived_metrics: {},
  constraints: [],
};

test('a metric can select a declared category or create a new one', () => {
  const schema = buildSchema({
    preset: 'demo',
    projectName: 'Demo',
    definition,
    overrides: {
      categories: { profiling: { label: 'Profiling', order: 50 } },
      raw_metrics: {
        cache_miss: {
          category: 'profiling',
          label: 'Cache miss rate',
          unit: 'ratio',
          goal: 'minimize',
          extractor: { source_file: 'bench.json', type: 'jsonpath', path: '$.miss', dtype: 'float' },
        },
        branch_predict: {
          category: 'brand_new',
          label: 'Branch mispredict',
          unit: 'ratio',
          goal: 'minimize',
          extractor: { source_file: 'bench.json', type: 'jsonpath', path: '$.mispredict', dtype: 'float' },
        },
      },
    },
  });

  assert.equal(schema.raw_metrics.cache_miss.category, 'profiling');
  assert.equal(schema.categories.profiling.label, 'Profiling');
  // Naming an undeclared category registers it instead of failing the session.
  assert.deepEqual(schema.categories.brand_new, { label: 'brand_new', order: 999 });

  const catalog = metricCatalog(schema);
  assert.equal(catalog.cache_miss.category, 'profiling');
  assert.equal(catalog.cache_miss.categoryLabel, 'Profiling');
  assert.equal(catalog.branch_predict.categoryLabel, 'brand_new');
});

test('metrics without a category are grouped by inference, not guessed as one bucket', () => {
  const schema = buildSchema({ preset: 'demo', projectName: 'Demo', definition });
  const catalog = metricCatalog(schema);
  assert.equal(catalog.total_loc.category, 'code');
  assert.equal(catalog.total_loc.categoryLabel, null);
  // A legacy schema keeps its shape so its locked environment hash stays valid.
  assert.equal('categories' in schema, false);
});

test('a legacy schema without categories still validates and keeps no new keys', () => {
  const legacy = validateSchema({
    schema_version: 1,
    preset: 'legacy',
    project_name: 'Legacy',
    eval_pipeline: { executable: 'node' },
    raw_metrics: {
      test_pass_rate: {
        label: 'Pass rate',
        unit: 'ratio',
        goal: 'maximize',
        extractor: { source_file: 'r.json', type: 'jsonpath', path: '$.pass', dtype: 'float' },
      },
    },
    derived_metrics: {},
    constraints: [],
  });
  assert.equal('categories' in legacy, false);
  assert.equal(metricCatalog(legacy).test_pass_rate.category, 'tests');
});
