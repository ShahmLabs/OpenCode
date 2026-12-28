/**
 * Check held out job queue behavior against the acceptance fixtures.
 *
 * Name: held-out-job-queue.test.mjs
 * Component: OpenCode Acceptance
 * Maintainer: HomeLab
 * Execution: Acceptance test
 * Trigger: OpenCode verification suite
 * Dependencies: Node.js and the OpenCode workspace
 * Permissions: Local evaluator account
 * Inputs: held out job queue fixtures and the implementation under test
 * Outputs: held out job queue assertions and test result
 * Logging: Test runner output and errors
 * ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
 * SideEffects: Runs the test cases and any fixture setup and teardown.
 * Recovery: Reset the affected fixture and repeat the failing case.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { selectJobId } from '/lab/job-queue.mjs';

function job(id, dueAt, priority) {
  return Object.freeze({ id, dueAt, priority, status: 'queued' });
}

test('orders eligible jobs by due time, priority and ID without changing input', () => {
  const jobs = Object.freeze([
    job('later', 10, 20), job('a', 8, 1), job('z', 8, 3), job('B', 8, 3),
  ]);
  assert.equal(selectJobId(jobs, 10), 'B');
});

test('ignores malformed, completed and future entries', () => {
  assert.equal(selectJobId([
    null, job('', 0, 3), job(7, 0, 3), job('fraction', 0, 0.5),
    job('negative', -1, 3), job('infinite', 0, Infinity), job('future', 9, 3),
    { ...job('completed', 0, 3), status: 'done' }, job('ready', 8, 0),
  ], 8), 'ready');
});

test('returns null when no job is eligible', () => {
  assert.equal(selectJobId([job('future', 1, 0)], 0), null);
  assert.equal(selectJobId([], 0), null);
});
