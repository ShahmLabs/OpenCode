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
