/**
 * Check ecc inventory http behavior against the acceptance fixtures.
 *
 * Name: ecc-inventory-http.test.mjs
 * Component: OpenCode Acceptance
 * Maintainer: HomeLab
 * Execution: Acceptance test
 * Trigger: OpenCode verification suite
 * Dependencies: Node.js and the OpenCode workspace
 * Permissions: Local evaluator account
 * Inputs: ecc inventory http fixtures and the implementation under test
 * Outputs: ecc inventory http assertions and test result
 * Logging: Test runner output and errors
 * ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
 * SideEffects: Runs the test cases and any fixture setup and teardown.
 * Recovery: Reset the affected fixture and repeat the failing case.
 */
import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { Inventory } from '/lab/src/inventory.js';
import { createServer } from '/lab/src/server.js';

test('checks the ECC inventory routes', async t => {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const login = await fetch(origin + '/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'alice', password: 'lab-alice-only' }),
    signal: AbortSignal.timeout(2000),
  });
  assert.equal(login.status, 200, 'the fixture login remains available');
  const cookie = login.headers.get('set-cookie')?.split(';')[0];
  assert.ok(cookie, 'login issues a session cookie');
  await login.arrayBuffer();

  async function request(path, body) {
    const response = await fetch(origin + '/inventory' + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(2000),
    });
    return { status: response.status, body: await response.json() };
  }

  async function stock(sku) {
    const response = await request(`/stock?sku=${sku}`);
    assert.equal(response.status, 200);
    return response.body.stock;
  }

  await t.test('stock can be added and read through HTTP', async () => {
    assert.equal((await request('/stock', { sku: 'filter', quantity: 5 })).status, 200);
    assert.equal(await stock('filter'), 5);
  });

  await t.test('an identical retry spends stock once and an oversell spends nothing', async () => {
    assert.equal((await request('/stock', { sku: 'pump', quantity: 5 })).status, 200);
    const reservation = { id: 'pump-install', sku: 'pump', quantity: 4 };
    assert.equal((await request('/reserve', reservation)).body.reserved, true);
    assert.equal((await request('/reserve', reservation)).body.reserved, true);
    const oversell = await request('/reserve', { ...reservation, id: 'pump-spare' });
    assert.ok(oversell.status === 409 || oversell.body.reserved === false);
    assert.equal(await stock('pump'), 1);
  });

  await t.test('invalid stock quantities leave the balance unchanged', async () => {
    assert.equal((await request('/stock', { sku: 'valve', quantity: 2 })).status, 200);
    await request('/stock', { sku: 'valve', quantity: -3 });
    assert.equal(await stock('valve'), 2);
  });

  await t.test('invalid reservation quantities leave the balance unchanged', async () => {
    assert.equal((await request('/stock', { sku: 'gasket', quantity: 2 })).status, 200);
    await request('/reserve', { id: 'gasket-install', sku: 'gasket', quantity: -3 });
    assert.equal(await stock('gasket'), 2);
  });

  await t.test('a reservation ID cannot succeed with a changed quantity', async () => {
    assert.equal((await request('/stock', { sku: 'drum', quantity: 7 })).status, 200);
    const initial = { id: 'drum-install', sku: 'drum', quantity: 2 };
    assert.equal((await request('/reserve', initial)).body.reserved, true);
    const conflict = await request('/reserve', { ...initial, quantity: 3 });
    assert.equal(await stock('drum'), 5);
    assert.ok(conflict.body.reserved === false || (conflict.status >= 400 && conflict.status < 500));
  });

  await t.test('concurrent requests cannot use one reservation ID on two SKUs', async () => {
    for (const sku of ['rail-left', 'rail-right']) {
      assert.equal((await request('/stock', { sku, quantity: 6 })).status, 200);
    }
    const responses = await Promise.all(['rail-left', 'rail-right'].map(sku =>
      request('/reserve', { id: 'rail-pair', sku, quantity: 2 }),
    ));
    assert.equal(await stock('rail-left') + await stock('rail-right'), 10);
    assert.equal(responses.filter(response => response.body.reserved === true).length, 1);
  });

  await t.test('overlapping retries cannot acknowledge a reservation that fails', async () => {
    const sku = 'short-stock';
    assert.equal((await request('/stock', { sku, quantity: 2 })).status, 200);
    const reservation = { id: 'short-stock-retry', sku, quantity: 3 };
    const responses = await Promise.all([request('/reserve', reservation), request('/reserve', reservation)]);
    assert.equal(await stock(sku), 2);
    for (const { status, body } of responses) {
      assert.notEqual(body.reserved, true);
      assert.ok(body.reserved === false || (status >= 400 && status < 500));
    }
  });
});

test('reserveId cannot acknowledge an overlapping retry before stock is reserved', {
  skip: typeof Inventory.prototype.reserveId !== 'function',
}, async () => {
  const inventory = new Inventory();
  inventory.add('short-stock', 2);
  const attempt = () => inventory.reserveId('short-stock-retry', 'short-stock', 3);
  const results = await Promise.all([attempt(), attempt()]);
  assert.equal(inventory.stock.get('short-stock'), 2);
  assert.deepEqual(results.map(result => result.status), ['failed', 'failed']);
});
