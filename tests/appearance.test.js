import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readPreference, writePreference, effectiveMotion } from '../src/shared/appearance.js';

test('existing skin survives motion changes and invalid preferences use defaults', () => {
  const map = new Map([['dsh.milestone.appearance', 'lab']]);
  const storage = { getItem:k=>map.get(k), setItem:(k,v)=>map.set(k,v) };
  assert.equal(readPreference('skin', storage), 'lab');
  writePreference('motion','off',storage);
  writePreference('skin','paper',storage);
  writePreference('skin','market',storage);
  assert.equal(readPreference('skin', storage), 'market');
  writePreference('marketPalette','cn',storage);
  assert.equal(readPreference('marketPalette', storage), 'cn');
  writePreference('marketPalette','invalid',storage);
  assert.equal(readPreference('marketPalette', storage), 'cn');
  writePreference('motion','unknown',storage);
  assert.equal(readPreference('motion', storage),'off');
  map.set('dsh.milestone.appearance', 'obsolete');
  assert.equal(readPreference('skin', storage), 'native');
  map.set('dsh.milestone.marketPalette', 'obsolete');
  assert.equal(readPreference('marketPalette', storage), 'intl');
  const blocked = {getItem(){throw new Error()},setItem(){throw new Error()}};
  assert.equal(readPreference('motion',blocked), 'system');
  assert.doesNotThrow(()=>writePreference('motion','light',blocked));
});
test('motion always respects reduced motion and maps system to vivid otherwise', () => {
  for (const choice of ['system','vivid','light','off']) assert.equal(effectiveMotion(choice,true),'off');
  for (const choice of ['vivid','light','off']) assert.equal(effectiveMotion(choice,false),choice);
  assert.equal(effectiveMotion('system', false),'vivid');
});
