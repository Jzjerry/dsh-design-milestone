import test from 'node:test';
import assert from 'node:assert/strict';
import { archiveLabels, animateArchiveCue, commitSummaries, constraintState } from '../src/shared/record-archive.js';

test('log never represents absent constraints as passed; failed evidence wins', () => {
  assert.equal(constraintState([]), 'check');
  for (const value of [undefined, null, 1, 'true']) assert.equal(constraintState([{constraints_passed:value}]), 'check');
  assert.equal(constraintState([{constraints_passed:true}, {}]), 'check');
  assert.equal(constraintState([{constraints_passed:true, failed_constraints:['limit']}]), 'fail');
  assert.equal(constraintState([{constraints_passed:true}]), 'pass');
});

test('cross-page groups retain whole-commit counts, failure precedence and latest nonblank paper title', () => {
  const rows = Array.from({length:20}, (_,i)=>({k:'abc',r:{constraints_passed:true,hypothesis:i===1?'First note':i>10?'Older note':' '}}));
  rows[17].r.constraints_passed = false;
  rows[19].r.constraints_passed = null;
  rows.push({k:'def',r:{}});
  const summaries = commitSummaries(rows);
  assert.deepEqual(summaries.get('abc'),{ count:20, state:'fail', hypothesis:'First note' });
  assert.deepEqual(summaries.get('def'),{ count:1, state:'check', hypothesis:'' });
});

test('off never plays; vivid location uses a stronger edge than light, vivid disclosure uses vertical motion', () => {
  const calls=[]; const el={animate:(...args)=>calls.push(args)};
  animateArchiveCue(el,'off',true); animateArchiveCue(el,'off',false); assert.equal(calls.length,0);
  animateArchiveCue(el,'light',true); animateArchiveCue(el,'vivid',true); animateArchiveCue(el,'vivid',false);
  assert.equal(calls[0][0][0].transform,'none');
  assert.notEqual(calls[1][0][0].boxShadow,calls[0][0][0].boxShadow);
  assert.ok(calls[1][1].duration > calls[0][1].duration);
  assert.match(calls[2][0][0].transform,/translateY/);
});

test('archive-specific strings exist in both languages', () => {
  assert.deepEqual(Object.keys(archiveLabels.en).sort(),Object.keys(archiveLabels['zh-CN']).sort());
});
