/**
 * Check time windows contract behavior against the acceptance fixtures.
 *
 * Name: time-windows-contract.test.mjs
 * Component: OpenCode Acceptance
 * Maintainer: HomeLab
 * Execution: Acceptance test
 * Trigger: OpenCode verification suite
 * Dependencies: Node.js and the OpenCode workspace
 * Permissions: Local evaluator account
 * Inputs: time windows contract fixtures and the implementation under test
 * Outputs: time windows contract assertions and test result
 * Logging: Test runner output and errors
 * ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
 * SideEffects: Runs the test cases and any fixture setup and teardown.
 * Recovery: Reset the affected fixture and repeat the failing case.
 */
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
