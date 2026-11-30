import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { registerPanelRoute } from '../src/host/panel.js';

test('rightbar body and title use the tab implementation ID, not its kind', async () => {
  let bundle;
  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8');
  runInNewContext(source, { window: { __ModuleLoader__: { load: value => { bundle = value; } } } });
  let tab;
  const slots = new Map();
  const open = [];
  const React = { createElement: (type, props) => ({ type, props }), useState: () => [true], useEffect() {} };
  bundle.factory(() => React).apply({
    effect: callback => callback(),
    sidebarRightTabs: { register: definition => { tab = definition; } },
    sidebarRight: { openTab: kind => open.push(kind) },
    slots: {
      register: (options, view) => slots.set(options.name, { options, view }),
      inject: (_owner, callback) => callback(),
    },
  });
  assert.notEqual(tab.id, tab.kind);
  for (const name of ['sidebar.right.pane.tab', 'sidebar.right.pane.tab.title']) {
    assert.equal(slots.get(name).options.key, tab.id);
  }
  slots.get('conversation.composer.dock').view().props.onClick();
  assert.deepEqual(open, [tab.kind]);
});

test('panel uses the authenticated Connection, and only resolves existing Agents', async () => {
  let route;
  const agent = { id: 'live' };
  const lookedUp = [];
  const loaded = [];
  const services = {
    connection: { fetch: { register: value => { route = value; return async () => {}; } } },
    agents: { get: id => { lookedUp.push(id); return id === agent.id ? agent : undefined; } },
    webServer: { register: () => assert.fail('must not register a public HTTP route') },
  };
  const ctx = { get: key => services[key] };
  const service = { panelSnapshot: async ({ agent }) => { loaded.push(agent); return { ok: true }; } };
  assert.equal(registerPanelRoute({ ctx: { get: key => key === 'connection' ? undefined : ctx.get(key) }, service }), undefined);
  assert.equal(typeof registerPanelRoute({ ctx, service }), 'function');
  assert.equal(route.path, '/api/milestone/snapshot');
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
});

const plain = (value) => JSON.parse(JSON.stringify(value));

async function loadChartInternals() {
  let bundle;
  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8');
  runInNewContext(source, { window: { __ModuleLoader__: { load: value => { bundle = value; } } } });
  const React = { createElement: () => null, useState: () => [undefined, () => {}], useEffect() {} };
  return bundle.factory(() => React).chartInternals;
}

test('chart offers record order on X only and every metric on both real axes', async () => {
  const { axisOptions } = await loadChartInternals();
  const options = axisOptions({ metrics: [{ name: 'total_loc', label: 'Total lines', unit: 'lines' }] });
  assert.deepEqual(plain(options.x.map(option => option.key)), ['__index__', 'total_loc']);
  assert.deepEqual(plain(options.y.map(option => option.key)), ['total_loc']);
});

test('chart skips records missing an axis instead of guessing a value', async () => {
  const { buildSeries } = await loadChartInternals();
  const records = [
    { record_id: 'a', commit: 'aaa', values: { total_loc: 10 } },
    { record_id: 'b', commit: 'bbb', values: {} },
    { record_id: 'c', commit: 'ccc', values: { total_loc: 12 } },
  ];
  const byOrder = buildSeries(records, '__index__', 'total_loc');
  assert.deepEqual(plain(byOrder.map(point => [point.x, point.y])), [[1, 10], [3, 12]]);

  const byMetric = buildSeries(
    [
      { record_id: 'x', commit: 'x', values: { total_loc: 30, code_files: 2 } },
      { record_id: 'y', commit: 'y', values: { total_loc: 20, code_files: 5 } },
    ],
    'total_loc',
    'code_files',
  );
  assert.deepEqual(plain(byMetric.map(point => [point.x, point.y])), [[20, 5], [30, 2]]);
});

test('chart scales cover every point on rounded tick bounds', async () => {
  const { niceScale, formatTick } = await loadChartInternals();
  const scale = niceScale(3831, 3900);
  assert.ok(scale.min <= 3831 && scale.max >= 3900);
  assert.equal([...scale.ticks].sort((a, b) => a - b).join(','), scale.ticks.join(','));
  assert.equal(scale.ticks[0], scale.min);
  assert.equal(scale.ticks.at(-1), scale.max);

  const flat = niceScale(7, 7);
  assert.ok(flat.min < 7 && flat.max > 7);
  assert.equal(formatTick(3831), '3.8k');
  assert.equal(formatTick(0.75), '0.75');
});
