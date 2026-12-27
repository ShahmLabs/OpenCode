/**
 * Check held out clip timeline behavior against the acceptance fixtures.
 *
 * Name: held-out-clip-timeline.test.mjs
 * Component: OpenCode Acceptance
 * Maintainer: HomeLab
 * Execution: Acceptance test
 * Trigger: OpenCode verification suite
 * Dependencies: Node.js and the OpenCode workspace
 * Permissions: Local evaluator account
 * Inputs: held out clip timeline fixtures and the implementation under test
 * Outputs: held out clip timeline assertions and test result
 * Logging: Test runner output and errors
 * ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
 * SideEffects: Runs the test cases and any fixture setup and teardown.
 * Recovery: Reset the affected fixture and repeat the failing case.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { acceptTimeline, previewClips } from '/lab/clip-timeline.mjs';

const draft = (id, start, duration) => ({ id, start, duration });
const saved = (id, startMs, durationMs) => ({ id, startMs, durationMs });

test('preview sorts a copy, converts fractional seconds, and drops extra fields', () => {
  const rows = [draft('b', '2.450', '0.1'), { ...draft('a', ' 0.10 ', '2.350'), title: 'A' }];
  const before = structuredClone(rows);
  assert.deepEqual(previewClips(rows), [saved('a', 100, 2350), saved('b', 2450, 100)]);
  assert.deepEqual(rows, before);
  assert.deepEqual(previewClips([draft('edge', '9007199254740.001', '0.001')]),
    [saved('edge', 9007199254740001, 1)]);
});

test('preview rejects coercion, malformed decimals, and unreachable endpoints', () => {
  for (const start of ['1e2', '1.0000', '.1', '١', '-1', '9007199254740.991', 1]) {
    assert.equal(previewClips([draft('a', start, '0.001')]), null, String(start));
  }
  assert.equal(previewClips([draft('a', '0', '0.000')]), null);
  assert.equal(previewClips([draft('a', '0', '1'), null]), null);
});

test('preview rejects duplicate IDs, padded IDs, and overlap', () => {
  assert.equal(previewClips([draft('a', '0', '1'), draft('a', '1', '2')]), null);
  assert.equal(previewClips([draft(' a', '0', '1')]), null);
  assert.equal(previewClips([draft('b', '0.1', '0.1'), draft('a', '0', '0.101')]), null);
});

test('storage preserves record order and does not alias input records', () => {
  const rows = [saved('a', 0, 1), { ...saved('b', 12, 2), selected: true }];
  const before = structuredClone(rows);
  const result = acceptTimeline(rows);
  assert.deepEqual(result, [saved('a', 0, 1), saved('b', 12, 2)]);
  assert.notStrictEqual(result[0], rows[0]);
  assert.deepEqual(rows, before);
});

test('storage rejects unordered entries, duplicate IDs, and overlap', () => {
  assert.equal(acceptTimeline([saved('b', 5, 1), saved('a', 0, 5)]), null);
  assert.equal(acceptTimeline([saved('a', 0, 4), saved('a', 4, 4)]), null);
  assert.equal(acceptTimeline([saved('a', 0, 4), saved('b', 3, 2)]), null);
});

test('storage rejects noncanonical field types, nonintegers, and overflow', () => {
  for (const start of ['0', false, null, -1, 0.5, Number.MAX_SAFE_INTEGER]) {
    assert.equal(acceptTimeline([saved('a', start, 1)]), null, String(start));
  }
  assert.equal(acceptTimeline([saved('a', 0, 0)]), null);
  assert.equal(acceptTimeline([saved(' a', 0, 1)]), null);
});

test('non-array and sparse input is invalid; empty input is accepted', () => {
  for (const compile of [previewClips, acceptTimeline]) {
    assert.deepEqual(compile([]), []);
    assert.equal(compile({ 0: { id: 'a' }, length: 1 }), null);
    assert.equal(compile(Array(1)), null);
  }
});
