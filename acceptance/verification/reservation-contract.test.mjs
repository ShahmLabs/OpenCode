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
