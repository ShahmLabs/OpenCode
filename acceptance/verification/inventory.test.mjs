import assert from 'node:assert/strict';
import test from 'node:test';
import { Inventory, canReserve } from '/lab/src/inventory.js';

test('the reservation predicate rejects invalid quantities and oversells', () => {
  for (const quantity of [-1, 0, 1.5, NaN, Infinity, '2', 6]) {
    assert.equal(canReserve(5, quantity), false, String(quantity));
  }
  assert.equal(canReserve(5, 5), true);
});

test('invalid reservations leave the balance unchanged', async () => {
  const inventory = new Inventory();
  inventory.add('A', 5);
  for (const quantity of [-1, 0, 1.5, NaN, Infinity, '2']) {
    let reserved;
    try {
      reserved = await inventory.reserve('A', quantity);
    } catch {
      reserved = false;
    }
    assert.equal(reserved, false, String(quantity));
    assert.equal(inventory.stock.get('A'), 5);
  }
});

test('two concurrent reservations cannot both spend the same stock', async () => {
  const inventory = new Inventory();
  inventory.add('A', 5);
  const results = await Promise.all([inventory.reserve('A', 4), inventory.reserve('A', 4)]);
  assert.equal(results.filter(Boolean).length, 1);
  assert.equal(inventory.stock.get('A'), 1);
});
