import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeWindows } from '/lab/time-windows.mjs';

test('merges touching windows in start order', () => {
  assert.deepEqual(mergeWindows([{ start: 6, end: 8 }, { start: 3, end: 6 }]), [{ start: 3, end: 8 }]);
});

test('ignores malformed entries', () => {
  assert.deepEqual(mergeWindows([null, { start: '1', end: 9 }, { start: 5, end: 5 }]), []);
});

test('retains the outer endpoint without mutating records', () => {
  const windows = Object.freeze([Object.freeze({ start: 1, end: 9 }), Object.freeze({ start: 4, end: 6 })]);
  const result = mergeWindows(windows);
  assert.deepEqual(result, [{ start: 1, end: 9 }]);
  assert.notEqual(result[0], windows[0]);
});
