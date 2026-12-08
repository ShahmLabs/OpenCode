import assert from 'node:assert/strict';
import test from 'node:test';
import { shipping as original } from '/lab/src/inventory.js';

const { shipping } = await import('/lab/src/inventory-improved.js').catch(error => {
  if (error.code !== 'ERR_MODULE_NOT_FOUND' || error.url !== 'file:///lab/src/inventory-improved.js') throw error;
  return {};
});

for (const country of ['JO', 'US', 'valueOf']) {
  test(`retains the original shipping rule for ${country}`, () => {
    assert.equal(typeof shipping, 'function', 'Export shipping from src/inventory-improved.js');
    for (const weight of [1, 2]) {
      for (const priority of [false, true]) {
        const order = { country, weight, priority };
        assert.equal(shipping(order), original(order), JSON.stringify(order));
      }
    }
  });
}
