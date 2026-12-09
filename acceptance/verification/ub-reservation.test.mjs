import assert from 'node:assert/strict';
import test from 'node:test';
import { Inventory } from '/lab/src/inventory.js';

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
