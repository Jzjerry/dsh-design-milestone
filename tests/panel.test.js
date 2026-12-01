import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { registerPanelRoute } from '../src/host/panel.js';
import {
  COMMIT_KEY,
  TELEMETRY_AXES,
  TIME_KEY,
  axisOptions,
  axisValue,
  buildScatter,
  buildSeries,
  formatTick,
  niceScale,
  pickScatterAxes,
  groupBySession,
  logApplicable,
  previousPoints,
} from '../src/shared/chart-math.js';
import { foldEvents, sampleAt, sessionSamples, summarizeSession } from '../src/host/telemetry.js';
import { MESSAGES, hasMessage, normalizeLocale, translate } from '../src/shared/i18n.js';

test('Milestone registers its branded sidebar tab without a composer button', async () => {
  let bundle;
  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8');
  runInNewContext(source, {
    window: { __ModuleLoader__: { load: value => { bundle = value; } } },
    document: { createElement: () => ({ getContext: () => ({}) }) },
    navigator: { userAgent: 'node' },
  });
  let tab;
  const slots = new Map();
  const React = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useState: () => [true],
    useEffect() {},
    useRef: () => ({ current: null }),
  };
  bundle.factory(() => React).apply({
    effect: callback => callback(),
    sidebarRightTabs: { register: definition => { tab = definition; } },
    slots: { register: (options, view) => slots.set(options.name, { options, view }) },
  });
  assert.notEqual(tab.id, tab.kind);
  for (const name of ['sidebar.right.pane.tab', 'sidebar.right.pane.tab.title']) {
    assert.equal(slots.get(name).options.key, tab.id);
  }
  const icon = tab.guide[0].icon({ size: 26 }).props;
  assert.equal(icon.width, 26);
  assert.match(icon.src, /^data:image\/svg\+xml[;,]/);
  const [header, contents] = icon.src.split(/,(.*)/s);
  const decoded = header.endsWith(';base64') ? Buffer.from(contents, 'base64').toString('utf8') : decodeURIComponent(contents);
  assert.equal(decoded.trim(), (await readFile(new URL('../icon.svg', import.meta.url), 'utf8')).trim());
  assert.equal(slots.get('sidebar.right.pane.tab.title').view().children[0].type, tab.guide[0].icon);
  assert.equal(slots.has('conversation.composer.dock'), false);
});

test('panel uses the authenticated Connection, and only resolves existing Agents', async () => {
  const routes = new Map();
  const agent = { id: 'live' };
  const lookedUp = [];
  const loaded = [];
  const relocked = [];
  const services = {
    connection: { fetch: { register: value => { routes.set(value.path, value); return async () => {}; } } },
    agents: { get: id => { lookedUp.push(id); return id === agent.id ? agent : undefined; } },
    webServer: { register: () => assert.fail('must not register a public HTTP route') },
  };
  const ctx = { get: key => services[key] };
  const service = {
    panelSnapshot: async ({ agent }) => { loaded.push(agent); return { ok: true }; },
    relockBaseline: async (input, meta) => { relocked.push({ input, meta }); return { baseline_id: 'base_new' }; },
  };
  assert.equal(registerPanelRoute({ ctx: { get: key => key === 'connection' ? undefined : ctx.get(key) }, service }), undefined);
  assert.equal(typeof registerPanelRoute({ ctx, service }), 'function');
  const route = routes.get('/api/milestone/snapshot');
  assert.ok(route);
  assert.deepEqual(route.methods, ['GET']);
  const url = `http://localhost${route.path}`;
  assert.equal((await route.fetch(new Request(url))).status, 400);
  assert.equal((await route.fetch(new Request(`${url}?sessionId=missing`))).status, 404);
  assert.deepEqual(loaded, []);
  const response = await route.fetch(new Request(`${url}?sessionId=live`));
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), { ok: true });
  assert.deepEqual(lookedUp, ['missing', 'live']);
  assert.strictEqual(loaded[0], agent);

  const relockRoute = routes.get('/api/milestone/relock');
  assert.ok(relockRoute);
  assert.deepEqual(relockRoute.methods, ['POST']);
  const relockUrl = `http://localhost${relockRoute.path}`;
  assert.equal((await relockRoute.fetch(new Request(relockUrl, { method: 'POST', body: '{bad' }))).status, 400);
  const relockRes = await relockRoute.fetch(new Request(relockUrl, {
    method: 'POST',
    body: JSON.stringify({ sessionId: 'live', expectedBaselineId: 'base_old', reason: 'human verified' }),
  }));
  assert.equal(relockRes.status, 200);
  assert.deepEqual(await relockRes.json(), { ok: true, baseline_id: 'base_new' });
  assert.equal(relocked[0].meta.actor, 'human');
  assert.strictEqual(relocked[0].meta.agent, agent);
});

test('chart offers the commit axis on X only and every metric on both real axes', () => {
  const options = axisOptions({ metrics: [{ name: 'total_loc', label: 'Total lines', unit: 'lines' }] });
  assert.deepEqual(options.x.map(option => option.key), [
    COMMIT_KEY,
    TIME_KEY,
    ...TELEMETRY_AXES.map(axis => axis.key),
    'total_loc',
  ]);
  assert.deepEqual(options.y.map(option => option.key), ['total_loc']);
  assert.equal(options.x[0].labelKey, 'chart.axis.commit');
});

test('chart skips records missing an axis instead of guessing a value', () => {
  const records = [
    { record_id: 'a', commit: 'aaa', values: { total_loc: 10 } },
    { record_id: 'b', commit: 'bbb', values: {} },
    { record_id: 'c', commit: 'ccc', values: { total_loc: 12 } },
  ];
  assert.deepEqual(
    buildSeries(records, { key: COMMIT_KEY }, { key: 'total_loc', source: 'value' }).map(point => [point.x, point.y]),
    [['aaa', 10], ['ccc', 12]],
  );

  const byMetric = buildSeries(
    [
      { record_id: 'x', commit: 'x', values: { total_loc: 30, code_files: 2 } },
      { record_id: 'y', commit: 'y', values: { total_loc: 20, code_files: 5 } },
    ],
    { key: 'total_loc', source: 'value' },
    { key: 'code_files', source: 'value' },
  );
  assert.deepEqual(byMetric.map(point => [point.x, point.y]), [[20, 5], [30, 2]]);
});

test('chart scales cover every point on rounded tick bounds', () => {
  const scale = niceScale(3831, 3900);
  assert.ok(scale.min <= 3831 && scale.max >= 3900);
  assert.deepEqual([...scale.ticks].sort((a, b) => a - b), scale.ticks);
  assert.equal(scale.ticks[0], scale.min);
  assert.equal(scale.ticks.at(-1), scale.max);

  const flat = niceScale(7, 7);
  assert.ok(flat.min < 7 && flat.max > 7);
  assert.equal(formatTick(3831), '3.8k');
  assert.equal(formatTick(60000), '60k');
  assert.equal(formatTick(2500000), '2.5M');
  assert.equal(formatTick(0.75), '0.75');
});

test('scatter keeps commit order, branch and only complete points', () => {
  const records = [
    { record_id: 'a', commit: 'aaa1111', branch: 'main', values: { total_loc: 10, test_pass_rate: 1 } },
    { record_id: 'b', commit: 'bbb2222', branch: 'exp', values: { total_loc: 12 } },
    { record_id: 'c', commit: 'ccc3333', branch: 'main', values: { total_loc: 15, test_pass_rate: 0.9 } },
  ];
  const points = buildScatter(
    records,
    { key: 'total_loc', source: 'value' },
    { key: 'test_pass_rate', source: 'value' },
  );
  assert.deepEqual(
    points.map(point => [point.record.record_id, point.x, point.y, point.branch]),
    [['a', 10, 1, 'main'], ['c', 15, 0.9, 'main']],
  );
});

test('both languages define every key and translate placeholders', () => {
  const english = Object.keys(MESSAGES.en).sort();
  const chinese = Object.keys(MESSAGES.zh).sort();
  assert.deepEqual(chinese, english);
  assert.equal(translate('zh-CN', 'chart.scatter'), '散点');
  assert.equal(translate('en-US', 'chart.scatter'), 'Scatter');
  assert.equal(translate('zh', 'meta.records', { count: 3 }), '3 条记录');
  assert.equal(translate('en', 'error.code', { code: 'X', message: 'boom' }), 'X: boom');
  assert.equal(translate('fr', 'chart.line'), 'Line');
  assert.equal(normalizeLocale('zh-Hant'), 'zh');
  assert.equal(normalizeLocale(undefined), 'en');
  assert.equal(translate('en', 'missing.key'), 'missing.key');
});

test('scatter axes prefer the objectives and avoid a degenerate pair', () => {
  const metrics = [{ key: 'max_file_loc' }, { key: 'test_pass_rate' }, { key: 'total_loc' }, { key: 'code_files' }];
  const objectives = [{ metric: 'max_file_loc' }, { metric: 'test_pass_rate' }];

  const flat = [
    { values: { max_file_loc: 938, test_pass_rate: 1, total_loc: 10, code_files: 2 } },
    { values: { max_file_loc: 938, test_pass_rate: 1, total_loc: 20, code_files: 3 } },
  ];
  assert.deepEqual(pickScatterAxes(flat, objectives, metrics), { x: 'total_loc', y: 'code_files' });

  const varying = [
    { values: { max_file_loc: 900, test_pass_rate: 1, total_loc: 10, code_files: 2 } },
    { values: { max_file_loc: 950, test_pass_rate: 0.9, total_loc: 20, code_files: 3 } },
  ];
  assert.deepEqual(pickScatterAxes(varying, objectives, metrics), { x: 'max_file_loc', y: 'test_pass_rate' });
});

test('metric names and units ship in both languages', () => {
  for (const name of ['total_loc', 'code_files', 'max_file_loc', 'test_pass_rate', 'avg_file_loc']) {
    assert.ok(hasMessage('en', `metric.${name}`), `en metric.${name}`);
    assert.ok(hasMessage('zh', `metric.${name}`), `zh metric.${name}`);
  }
  for (const unit of ['lines', 'files', 'ratio', 'lines/file']) {
    assert.ok(hasMessage('zh', `unit.${unit}`), `zh unit.${unit}`);
  }
  assert.equal(translate('zh', 'metric.total_loc'), '总代码行数');
  assert.equal(translate('en', 'metric.total_loc'), 'Total lines of code');
  assert.equal(translate('zh', 'unit.lines'), '行');
  assert.equal(hasMessage('zh', 'metric.unknown_metric'), false);
});

test('telemetry counts step starts independently of turns and samples the past', () => {
  const events = [
    { type: 'turn/start', time: 1000, data: { turn: 1 } },
    { type: 'step/start', time: 1100, data: { turn: 1, step: 1 } },
    { type: 'assistant/message', time: 2000, data: { usage: { inputTokens: 100, outputTokens: 40 } } },
    { type: 'step/end', time: 2050, data: { turn: 1, step: 1 } },
    { type: 'step/start', time: 2080, data: { turn: 1, step: 2 } },
    { type: 'turn/end', time: 2100, data: { turn: 1 } },
    { type: 'turn/start', time: 3000, data: { turn: 2 } },
    { type: 'step/start', time: 3100, data: { turn: 2, step: 1 } },
    { type: 'assistant/message', time: 4000, data: { usage: { totalTokens: 200 } } },
  ];
  assert.deepEqual(foldEvents(events), { turns: 2, steps: 3, tokens: 340 });

  const summary = summarizeSession({ createdAt: 0, events, now: 9000 });
  assert.equal(summary.turns, 2);
  assert.equal(summary.steps, 3);
  assert.equal(summary.tokens, 340);
  assert.equal(summary.elapsed_ms, 9000);
  assert.equal(summary.token_source, 'session');

  const samples = sessionSamples({ createdAt: 0, events });
  assert.deepEqual(samples.map(sample => [sample.at, sample.turns, sample.steps, sample.tokens]), [
    [1000, 1, 0, 0],
    [1100, 1, 1, 0],
    [2000, 1, 1, 140],
    [2080, 1, 2, 140],
    [3000, 2, 2, 140],
    [3100, 2, 3, 140],
    [4000, 2, 3, 340],
  ]);
  assert.equal(sampleAt(samples, 2500).tokens, 140);
  assert.equal(sampleAt(samples, 5000).tokens, 340);
  assert.equal(sampleAt(samples, 500), undefined);
});

test('telemetry axes read the record snapshot and skip records without one', () => {
  const turnsAxis = TELEMETRY_AXES[0];
  const tokensAxis = TELEMETRY_AXES[1];
  const durationAxis = TELEMETRY_AXES[2];
  assert.equal(axisValue({ telemetry: { turns: 3 } }, turnsAxis), 3);
  assert.equal(axisValue({ values: { turns: 9 } }, turnsAxis), null);
  assert.equal(axisValue({ telemetry: { elapsed_ms: 150000 } }, durationAxis), 2.5);

  const points = buildSeries(
    [
      { record_id: 'a', commit: 'aaa', values: { total_loc: 10 }, telemetry: { turns: 2, tokens: 5000 } },
      { record_id: 'b', commit: 'bbb', values: { total_loc: 12 } },
      { record_id: 'c', commit: 'ccc', values: { total_loc: 14 }, telemetry: { turns: 5, tokens: 9000 } },
    ],
    turnsAxis,
    { key: 'total_loc', source: 'value' },
  );
  assert.deepEqual(points.map(point => [point.x, point.y]), [[2, 10], [5, 14]]);
  assert.equal(axisValue({ telemetry: { tokens: 9000 } }, tokensAxis), 9000);
});

test('records group by session, keeping commit order inside each group', () => {
  const points = [
    { x: 1, y: 1, record: { session_id: 's1', commit: 'a' } },
    { x: 2, y: 2, record: { session_id: 's2', commit: 'b' } },
    { x: 3, y: 3, record: { session_id: 's1', commit: 'c' } },
  ];
  const groups = groupBySession(points);
  assert.deepEqual(groups.map(group => [group.sessionId, group.points.map(point => point.x)]), [
    ['s1', [1, 3]],
    ['s2', [2]],
  ]);
});

test('axis options carry a category so the panel can group them', () => {
  const options = axisOptions({
    metrics: [
      { name: 'total_loc', label: 'Total lines', unit: 'lines', category: 'code', categoryLabel: 'Code size' },
      { name: 'test_pass_rate', label: 'Pass rate', unit: 'ratio', category: 'tests', categoryLabel: null },
    ],
  });
  assert.equal(options.x.find(option => option.key === COMMIT_KEY).category, 'git');
  assert.equal(options.x.find(option => option.key === TIME_KEY).category, 'git');
  assert.equal(options.x.find(option => option.key === TELEMETRY_AXES[0].key).category, 'dsh');
  const loc = options.y.find(option => option.key === 'total_loc');
  assert.equal(loc.category, 'code');
  assert.equal(loc.categoryLabel, 'Code size');
  assert.equal(options.y.find(option => option.key === 'test_pass_rate').category, 'tests');
});

test('log axes reject zero, negative and non-numeric samples', () => {
  assert.equal(logApplicable([1, 10, 0.5]), true);
  assert.equal(logApplicable([1, 0]), false);
  assert.equal(logApplicable([-1, 5]), false);
  assert.equal(logApplicable(['a3f91c8', '0b2e04d']), false);
  assert.equal(logApplicable([]), false);
});

test('the previous point follows commit order, not array order', () => {
  const points = [
    { x: 3, y: 30, order: 2, record: { record_id: 'c', commit: 'ccccccc' } },
    { x: 1, y: 10, order: 0, record: { record_id: 'a', commit: 'aaaaaaa' } },
    { x: 2, y: 22, order: 1, record: { record_id: 'b', commit: 'bbbbbbb' } },
  ];
  const previous = previousPoints(points);
  assert.equal(previous.get('a'), undefined);
  assert.equal(previous.get('b').dy, 12);
  assert.equal(previous.get('b').dx, 1);
  assert.equal(previous.get('c').dy, 8);
  assert.equal(previous.get('c').point.record.record_id, 'b');

  // Across a metric epoch boundary (`c` at index 0 has a new Y signature), dy is suppressed.
  const splitPrevious = previousPoints(points, { yKeys: ['e2', 'e1', 'e1'] });
  assert.equal(splitPrevious.get('b').dy, 12);
  assert.equal(splitPrevious.get('c').dy, null);
  assert.equal(splitPrevious.get('c').dx, 1);
});
