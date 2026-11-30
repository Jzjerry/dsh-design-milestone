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
