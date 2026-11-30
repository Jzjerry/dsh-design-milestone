import assert from 'node:assert/strict';
import test from 'node:test';
import { comparableDelta, cueDuration, observeChartTheme, scatterLinks } from '../src/shared/chart-presentation.js';

test('scatter arrows follow original indices within identified sessions, never across sessions', () => {
  const points = ['a', 'b', undefined, 'b', 'a', ''].map((session_id, i) => ({ record: { session_id, branch: `b${i}` } }));
  assert.deepEqual(scatterLinks(points, branch => branch), [
    { from: 1, to: 3, color: 'b3' }, { from: 0, to: 4, color: 'b4' },
  ]);
});

test('readout compares only the preceding eligible run, not the nearest plotted point', () => {
  const make = (record_id, v, overrides = {}) => ({ record_id, evaluated_at:'2026-01-01T00:00:10Z', baseline_id:'base', schema_hash:'spec', session_id:'a', branch:'main', trust_level:'VERIFIED', constraints_passed:true, values:{speed:v}, ...overrides });
  const prior = make('prior', 0,{evaluated_at:'2026-01-01T00:00:20Z'}), chosen = make('selected', -3,{evaluated_at:'2026-01-01T00:00:30Z'});
  const rows = [make('older',5),prior,make('other',100,{session_id:'b'}),make('fork',20,{branch:'dev'}),
    make('tainted',1,{trust_level:'TAINTED'}),make('bad',1,{constraints_passed:false}),make('notNumber','2'),
    make('differentBaseline',5,{baseline_id:'other'}),chosen,make('later',99)];
  assert.deepEqual(comparableDelta(rows.toReversed(),chosen,'speed'), {delta:-3,record:prior});
  assert.equal(comparableDelta([...rows,{...prior,record_id:'ambiguous'}],chosen,'speed'),null);
  assert.equal(comparableDelta([{...prior,schema_hash:'old'},chosen],chosen,'speed'),null);
  for (const overrides of [{branch:null},{session_id:null},{baseline_id:null},{schema_hash:null},{evaluated_at:null},{constraints_passed:false},{trust_level:'ARTIFACT'}])
    assert.equal(comparableDelta(rows,{...chosen,...overrides},'speed'),null);
  assert.equal(comparableDelta(rows,rows[0],'speed'),null);
  assert.equal(comparableDelta(rows,chosen,'missing'),null);
});

test('only a strictly newer user cue can animate; polling, mount, reduced and disabled stay still', () => {
  for (const motion of ['light','vivid']) {
    assert.equal(cueDuration(0,0,motion,false),0);
    assert.equal(cueDuration(5,5,motion,false),0);
    assert.equal(cueDuration(5,4,motion,false),0);
    assert.equal(cueDuration(5,6,motion,true),0);
  }
  assert.equal(cueDuration(5,6,'off',false),0);
  assert.ok(cueDuration(5,6,'vivid',false)>cueDuration(5,6,'light',false));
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
