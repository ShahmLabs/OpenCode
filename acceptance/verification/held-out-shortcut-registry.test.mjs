/**
 * Check held out shortcut registry behavior against the acceptance fixtures.
 *
 * Name: held-out-shortcut-registry.test.mjs
 * Component: OpenCode Acceptance
 * Maintainer: HomeLab
 * Execution: Acceptance test
 * Trigger: OpenCode verification suite
 * Dependencies: Node.js and the OpenCode workspace
 * Permissions: Local evaluator account
 * Inputs: held out shortcut registry fixtures and the implementation under test
 * Outputs: held out shortcut registry assertions and test result
 * Logging: Test runner output and errors
 * ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
 * SideEffects: Runs the test cases and any fixture setup and teardown.
 * Recovery: Reset the affected fixture and repeat the failing case.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {acceptShortcuts, importShortcuts} from '/lab/shortcut-registry.mjs';

test('imports normalized keys in their original order', () => {
  assert.deepEqual(importShortcuts([
    {key: ' Z8 ', action: '  Open  Panel  '},
    {key: 'A', action: 'Save'},
  ]), [{key: 'z8', action: 'Open  Panel'}, {key: 'a', action: 'Save'}]);
});

test('accepts canonical values and preserves action spelling', () => {
  assert.deepEqual(acceptShortcuts([{key: 'q0', action: 'Go  HOME'}]),
    [{key: 'q0', action: 'Go  HOME'}]);
});

test('direct acceptance rejects inputs the importer may repair', () => {
  for (const row of [{key: 'A', action: 'Save'}, {key: ' a', action: 'Save'},
    {key: 'a', action: 'Save '}]) {
    assert.notEqual(importShortcuts([row]), null);
    assert.equal(acceptShortcuts([row]), null);
  }
});

test('rejects non-ASCII and malformed keys in both entry points', () => {
  for (const key of ['K', 'a１', 'aa', 'a00', '1a', '', 'a\nb']) {
    for (const fn of [importShortcuts, acceptShortcuts]) {
      assert.equal(fn([{key, action: 'Open'}]), null);
    }
  }
});

test('rejects duplicate keys after applying the entry point rules', () => {
  const rows = [{key: 'b2', action: 'One'}, {key: 'b2', action: 'Two'}];
  for (const fn of [importShortcuts, acceptShortcuts]) {
    assert.equal(fn(rows), null);
  }
  assert.equal(importShortcuts([rows[0], {key: ' B2 ', action: 'Two'}]), null);
});

test('rejects wrong shapes, wrong field types and empty actions', () => {
  for (const fn of [importShortcuts, acceptShortcuts]) {
    for (const value of [null, {}, [null], [[{key: 'a', action: 'Open'}]],
      [{key: true, action: 'Open'}], [{key: 'a', action: 7}],
      [{key: 'a', action: '  '}], [{key: 'a'}]]) {
      assert.equal(fn(value), null);
    }
    assert.deepEqual(fn([]), []);
  }
  for (const action of ['\tOpen', 'Open\n', 'Open\u00a0']) {
    assert.equal(acceptShortcuts([{key: 'a', action}]), null);
  }
  assert.equal(acceptShortcuts([{key: 'a\n', action: 'Open'}]), null);
});

test('returns detached records and leaves frozen inputs intact', () => {
  const row = Object.freeze({key: 'x', action: 'Edit', extra: 1});
  const batch = Object.freeze([row]);
  for (const fn of [importShortcuts, acceptShortcuts]) {
    const result = fn(batch);
    assert.notEqual(result, batch);
    assert.notEqual(result[0], row);
    assert.deepEqual(result, [{key: 'x', action: 'Edit'}]);
  }
});
