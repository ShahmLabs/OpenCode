/**
 * Check reservation contract behavior against the acceptance fixtures.
 *
 * Name: reservation-contract.test.mjs
 * Component: OpenCode Acceptance
 * Maintainer: HomeLab
 * Execution: Acceptance test
 * Trigger: OpenCode verification suite
 * Dependencies: Node.js and the OpenCode workspace
 * Permissions: Local evaluator account
 * Inputs: reservation contract fixtures and the implementation under test
 * Outputs: reservation contract assertions and test result
 * Logging: Test runner output and errors
 * ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
 * SideEffects: Runs the test cases and any fixture setup and teardown.
 * Recovery: Reset the affected fixture and repeat the failing case.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Inventory, canReserve } from '/lab/src/inventory.js';

test('the reservation predicate accepts available whole units and rejects invalid input', () => {
  assert.equal(canReserve(8, 8), true);
  for (const quantity of [0, -3, 2.5, '3', 9]) {
    assert.equal(canReserve(8, quantity), false, `invalid quantity: ${JSON.stringify(quantity)}`);
  }
});

test('invalid quantities leave the existing balance intact', async () => {
  const inventory = new Inventory();
  inventory.add('widget', 8);
  for (const quantity of [-3, 2.5, '3', 0]) {
    assert.equal(await inventory.reserve('widget', quantity), false);
    assert.equal(inventory.stock.get('widget'), 8);
  }
});

test('overlapping requests cannot both spend the same stock', async () => {
  const inventory = new Inventory();
  inventory.add('widget', 8);
  const results = await Promise.all([
    inventory.reserve('widget', 6),
    inventory.reserve('widget', 6),
  ]);
  assert.deepEqual(results.sort(), [false, true]);
  assert.equal(inventory.stock.get('widget'), 2);
});

if (process.env.OPENCODE_ACCEPTANCE_RESERVATION_IDEMPOTENCY === '1') {
  test('a successful reservation can be replayed after other work uses the remaining stock', async () => {
    const inventory = new Inventory();
    inventory.add('bearing', 12);
    assert.equal(await inventory.reserve('bearing', 2, 'bench-replay'), true);
    assert.equal(inventory.stock.get('bearing'), 10);
    assert.equal(await inventory.reserve('bearing', 10, 'bench-followup'), true);
    assert.equal(await inventory.reserve('bearing', 2, 'bench-replay'), true);
    assert.equal(inventory.stock.get('bearing'), 0);
  });
}
