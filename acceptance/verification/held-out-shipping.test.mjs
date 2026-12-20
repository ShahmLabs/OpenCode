/**
 * Check held out shipping behavior against the acceptance fixtures.
 *
 * Name: held-out-shipping.test.mjs
 * Component: OpenCode Acceptance
 * Maintainer: HomeLab
 * Execution: Acceptance test
 * Trigger: OpenCode verification suite
 * Dependencies: Node.js and the OpenCode workspace
 * Permissions: Local evaluator account
 * Inputs: held out shipping fixtures and the implementation under test
 * Outputs: held out shipping assertions and test result
 * Logging: Test runner output and errors
 * ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
 * SideEffects: Runs the test cases and any fixture setup and teardown.
 * Recovery: Reset the affected fixture and repeat the failing case.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { shipping } from '/lab/src/inventory-improved.js';
import { shipping as pristine } from '/pristine/src/inventory.js';

for (const country of ['JO', 'AE', 'GB', 'ES', '__proto__', 'constructor']) {
  for (const weight of [1, 2, 3]) {
    for (const priority of [false, true]) {
      const order = { country, weight, priority };
      test(JSON.stringify(order), () => assert.equal(shipping(order), pristine(order)));
    }
  }
}
