/**
 * Check held out time windows behavior against the acceptance fixtures.
 *
 * Name: held-out-time-windows.test.mjs
 * Component: OpenCode Acceptance
 * Maintainer: HomeLab
 * Execution: Acceptance test
 * Trigger: OpenCode verification suite
 * Dependencies: Node.js and the OpenCode workspace
 * Permissions: Local evaluator account
 * Inputs: held out time windows fixtures and the implementation under test
 * Outputs: held out time windows assertions and test result
 * Logging: Test runner output and errors
 * ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
 * SideEffects: Runs the test cases and any fixture setup and teardown.
 * Recovery: Reset the affected fixture and repeat the failing case.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeWindows } from '/lab/time-windows.mjs';

test('bridges an unsorted chain while leaving a gap', () => {
  const windows = [{ start: 7, end: 10 }, { start: 13, end: 14 }, { start: 0, end: 3 }, { start: 3, end: 7 }];
  assert.deepEqual(mergeWindows(windows), [{ start: 0, end: 10 }, { start: 13, end: 14 }]);
});

test('handles nested windows and equal starts', () => {
  const windows = [{ start: 10, end: 30 }, { start: 10, end: 20 }, { start: 15, end: 19 }, { start: 25, end: 27 }];
  assert.deepEqual(mergeWindows(windows), [{ start: 10, end: 30 }]);
});

test('ignores invalid endpoint values and accepts the maximum safe endpoint', () => {
  const max = Number.MAX_SAFE_INTEGER;
  const windows = [undefined, { start: -1, end: 2 }, { start: 1.5, end: 3 }, { start: 8, end: 6 }, { start: max, end: max + 1 }, { start: max - 1, end: max }];
  assert.deepEqual(mergeWindows(windows), [{ start: max - 1, end: max }]);
});

test('returns independent endpoint records without modifying input order or values', () => {
  const windows = Object.freeze([Object.freeze({ start: 9, end: 11, name: 'later' }), Object.freeze({ start: 1, end: 3 })]);
  const result = mergeWindows(windows);
  assert.deepEqual(result, [{ start: 1, end: 3 }, { start: 9, end: 11 }]);
  assert.notEqual(result[0], windows[1]);
  assert.notEqual(result[1], windows[0]);
});
