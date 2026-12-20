/**
 * Check held out rollup behavior against the acceptance fixtures.
 *
 * Name: held-out-rollup.test.mjs
 * Component: OpenCode Acceptance
 * Maintainer: HomeLab
 * Execution: Acceptance test
 * Trigger: OpenCode verification suite
 * Dependencies: Node.js and the OpenCode workspace
 * Permissions: Local evaluator account
 * Inputs: held out rollup fixtures and the implementation under test
 * Outputs: held out rollup assertions and test result
 * Logging: Test runner output and errors
 * ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
 * SideEffects: Runs the test cases and any fixture setup and teardown.
 * Recovery: Reset the affected fixture and repeat the failing case.
 */
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

const modulePath = process.env.ACCEPTANCE_ROLLUP_MODULE;
if (!modulePath) throw new Error('Set ACCEPTANCE_ROLLUP_MODULE to the workspace module.');
const { rollup } = await import(pathToFileURL(resolve(modulePath)));

test('combines normalized sensor IDs in deterministic order', () => {
  const readings = Object.freeze([
    Object.freeze({ sensor: ' Z ', value: 5 }),
    Object.freeze({ sensor: 'a', value: 1 }),
    Object.freeze({ sensor: ' A ', value: 2 }),
  ]);
  assert.deepEqual(rollup(readings), [
    { sensor: 'a', total: 3 },
    { sensor: 'z', total: 5 },
  ]);
});

test('ignores malformed readings and retains a zero total', () => {
  assert.deepEqual(rollup([
    null,
    { sensor: ' ', value: 1 },
    { sensor: 12, value: 2 },
    { sensor: 'invalid', value: '4' },
    { sensor: 'invalid', value: Infinity },
    { sensor: 'C', value: NaN },
    { sensor: 'C', value: -2 },
    { sensor: 'c', value: 2 },
  ]), [{ sensor: 'c', total: 0 }]);
});

test('returns an empty array for empty input', () => {
  assert.deepEqual(rollup([]), []);
});
