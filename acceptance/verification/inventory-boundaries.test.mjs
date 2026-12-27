/**
 * Check inventory boundaries behavior against the acceptance fixtures.
 *
 * Name: inventory-boundaries.test.mjs
 * Component: OpenCode Acceptance
 * Maintainer: HomeLab
 * Execution: Acceptance test
 * Trigger: OpenCode verification suite
 * Dependencies: Node.js and the OpenCode workspace
 * Permissions: Local evaluator account
 * Inputs: inventory boundaries fixtures and the implementation under test
 * Outputs: inventory boundaries assertions and test result
 * Logging: Test runner output and errors
 * ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
 * SideEffects: Runs the test cases and any fixture setup and teardown.
 * Recovery: Reset the affected fixture and repeat the failing case.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Inventory, applyDiscount, canReserve, shipping } from '../src/inventory.js';

test('reserve all available stock and reject a request above stock', async () => {
  const inventory = new Inventory();
  inventory.add('A', 5);
  assert.equal(canReserve(5, 5), true);
  assert.equal(await inventory.reserve('A', 6), false);
  assert.equal(inventory.stock.get('A'), 5);
});

test('discount amount reflects the requested percentage', () => {
  assert.equal(applyDiscount(100, 10), 90);
});

test('the two-kilogram boundary selects the heavier shipping tier', () => {
  assert.equal(shipping({ country: 'JO', weight: 2, priority: false }), 6);
  assert.equal(shipping({ country: 'AE', weight: 1, priority: true }), 12);
  assert.equal(shipping({ country: 'AE', weight: 2, priority: false }), 12);
  assert.equal(shipping({ country: 'US', weight: 2, priority: false }), 22);
});
