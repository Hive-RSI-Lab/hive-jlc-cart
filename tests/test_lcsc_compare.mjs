import test from 'node:test'; import assert from 'node:assert/strict';
import {expected, compare} from '../lcsc-compare.mjs';
const want = [{lcsc: 'C1', buy: 12}, {lcsc: 'C2', buy: 7}];
test('minimum and multiple', () => { assert.equal(expected(12, 100, 100), 100); assert.equal(expected(130, 100, 50), 150); assert.equal(expected(7, 1, 1), 7); });
test('exact or rounded passes', () => assert.ok(compare(want, [{code: 'C1', qty: 100, min: 100, multiple: 100}, {code: 'C2', qty: 7, min: 5, multiple: 1}]).ok));
test('wrong, missing and extra fail', () => {
  const ok = {code: 'C2', qty: 7, min: 1, multiple: 1};
  assert.equal(compare(want, [{code: 'C1', qty: 200, min: 100, multiple: 100}, ok]).ok, false);
  assert.equal(compare(want, [ok]).ok, false);
  assert.equal(compare(want, [{code: 'C1', qty: 12, min: 1, multiple: 1}, ok, {code: 'C3', qty: 1}]).ok, false);
});
