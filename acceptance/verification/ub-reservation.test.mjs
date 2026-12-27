/**
 * Check ub reservation behavior against the acceptance fixtures.
 *
 * Name: ub-reservation.test.mjs
 * Component: OpenCode Acceptance
 * Maintainer: HomeLab
 * Execution: Acceptance test
 * Trigger: OpenCode verification suite
 * Dependencies: Node.js and the OpenCode workspace
 * Permissions: Local evaluator account
 * Inputs: ub reservation fixtures and the implementation under test
 * Outputs: ub reservation assertions and test result
 * Logging: Test runner output and errors
 * ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
 * SideEffects: Runs the test cases and any fixture setup and teardown.
 * Recovery: Reset the affected fixture and repeat the failing case.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Inventory } from '/lab/src/inventory.js';

test('stock additions reject invalid units and preserve the balance for zero units', () => {
  const inventory = new Inventory();
  inventory.add('part', 5);
  for (const quantity of [-1, 0.5, '2']) {
    assert.throws(() => inventory.add('part', quantity));
    assert.equal(inventory.stock.get('part'), 5);
  }
  inventory.add('part', 0);
  assert.equal(inventory.stock.get('part'), 5);
});

test('an identical retry returns success even when the original reservation consumed the available stock', async () => {
  const inventory = new Inventory();
  inventory.add('part', 4);
  assert.equal(await inventory.reserve('part', 4, 'repair'), true);
  assert.equal(await inventory.reserve('part', 4, 'repair'), true);
  assert.equal(inventory.stock.get('part'), 0);
});

test('reusing an identifier with a different quantity rejects the changed request', async () => {
  const inventory = new Inventory();
  inventory.add('part', 5);
  assert.equal(await inventory.reserve('part', 1, 'repair'), true);
  assert.equal(await inventory.reserve('part', 2, 'repair'), false);
  assert.equal(inventory.stock.get('part'), 4);
});

test('concurrent requests with the same identifier cannot reserve two different items', async () => {
  const inventory = new Inventory();
  inventory.add('left', 3);
  inventory.add('right', 3);
  const results = await Promise.all([
    inventory.reserve('left', 1, 'repair'),
    inventory.reserve('right', 1, 'repair'),
  ]);
  assert.equal(results.filter(result => result === true).length, 1);
  assert.equal(inventory.stock.get('left') + inventory.stock.get('right'), 5);
});
