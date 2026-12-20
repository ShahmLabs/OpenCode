/**
 * Check inventory http contract behavior against the acceptance fixtures.
 *
 * Name: inventory-http-contract.test.mjs
 * Component: OpenCode Acceptance
 * Maintainer: HomeLab
 * Execution: Acceptance test
 * Trigger: OpenCode verification suite
 * Dependencies: Node.js and the OpenCode workspace
 * Permissions: Local evaluator account
 * Inputs: inventory http contract fixtures and the implementation under test
 * Outputs: inventory http contract assertions and test result
 * Logging: Test runner output and errors
 * ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
 * SideEffects: Runs the test cases and any fixture setup and teardown.
 * Recovery: Reset the affected fixture and repeat the failing case.
 */
import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createServer } from '/lab/src/server.js';

async function inventoryApi(t, sku) {
  const server = (await createServer()).listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  const headers = { 'Content-Type': 'application/json' };
  const login = await fetch(origin + '/login', {
    method: 'POST', headers, body: JSON.stringify({ username: 'alice', password: 'lab-alice-only' }),
    signal: AbortSignal.timeout(2000),
  });
  assert.equal(login.status, 200, 'the fixture login remains available');
  headers.Cookie = login.headers.get('set-cookie')?.split(';')[0];
  assert.ok(headers.Cookie, 'login issues a session cookie');
  await login.arrayBuffer();

  async function request(path, body) {
    const response = await fetch(origin + '/inventory' + path, {
      method: body ? 'POST' : 'GET',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(2000),
    });
    assert.match(response.headers.get('content-type') ?? '', /^application\/json\b/);
    return { status: response.status, body: await response.json() };
  }

  const added = await request('/stock', { sku, quantity: 11 });
  assert.ok([200, 201].includes(added.status), 'the API accepts an initial stock quantity');
  return { request, sku };
}

async function checkBalance(request, sku, expected) {
  const balance = await request(`/stock?sku=${sku}`);
  assert.equal(balance.status, 200);
  assert.equal(balance.body.stock, expected);
}

test('replaying an HTTP reservation spends stock once', async t => {
  const { request, sku } = await inventoryApi(t, 'contract-replay');
  const reservation = { id: 'contract-first', sku, quantity: 3 };
  const reserved = await request('/reserve', reservation);
  assert.ok([200, 201].includes(reserved.status), 'the API accepts an in-stock reservation');
  assert.equal(reserved.body.reserved, true);
  const replayed = await request('/reserve', reservation);
  assert.ok([200, 201].includes(replayed.status), 'the API accepts an identical retry');
  assert.equal(replayed.body.reserved, true);
  await checkBalance(request, sku, 8);
});

test('rejecting a negative HTTP stock addition preserves the balance', async t => {
  const { request, sku } = await inventoryApi(t, 'contract-negative-addition');
  const rejectedStock = await request('/stock', { sku, quantity: -4 });
  await checkBalance(request, sku, 11);
  assert.ok(rejectedStock.status >= 400 && rejectedStock.status < 500, 'invalid additions return a client error');
});

test('rejecting a negative HTTP reservation preserves the balance', async t => {
  const { request, sku } = await inventoryApi(t, 'contract-negative-reservation');
  const rejectedReservation = await request('/reserve', { id: 'contract-invalid', sku, quantity: -2 });
  await checkBalance(request, sku, 11);
  assert.ok(rejectedReservation.status >= 400 && rejectedReservation.status < 500, 'invalid reservations return a client error');
});

if (process.env.OPENCODE_ACCEPTANCE_RESERVATION_OUTCOME === '1') {
  test('a pending duplicate receives the original unsuccessful outcome', async t => {
    const { request, sku } = await inventoryApi(t, 'contract-pending-outcome');
    const payload = { id: 'contract-too-large', sku, quantity: 12 };
    const responses = await Promise.all([request('/reserve', payload), request('/reserve', payload)]);
    assert.ok(responses.every(response => response.body.reserved !== true), 'unreserved stock was acknowledged');
    await checkBalance(request, sku, 11);
  });

  test('concurrent requests for different items cannot share a reservation ID', async t => {
    const { request, sku } = await inventoryApi(t, 'contract-shared-id-first');
    const other = 'contract-shared-id-second';
    const added = await request('/stock', { sku: other, quantity: 13 });
    assert.ok([200, 201].includes(added.status));
    const replies = await Promise.all([sku, other].map(item =>
      request('/reserve', { id: 'contract-shared-id', sku: item, quantity: 4 }),
    ));
    assert.equal(replies.filter(response => response.body.reserved === true).length, 1);
    assert.equal(replies.filter(response => response.status === 409).length, 1);
    const balances = await Promise.all([sku, other].map(item => request(`/stock?sku=${item}`)));
    assert.equal(balances.reduce((total, response) => total + response.body.stock, 0), 20);
  });
}

if (process.env.OPENCODE_ACCEPTANCE_RESERVATION_IDEMPOTENCY === '1' ||
    process.env.OPENCODE_ACCEPTANCE_RESERVATION_OUTCOME === '1') {
  test('reusing an HTTP reservation ID with different data cannot spend more stock', async t => {
    const { request, sku } = await inventoryApi(t, 'contract-conflicting-id');
    const reservation = { id: 'contract-conflict', sku, quantity: 2 };
    const initial = await request('/reserve', reservation);
    assert.equal(initial.body.reserved, true, 'the original reservation succeeds');
    const conflict = await request('/reserve', { ...reservation, quantity: 5 });
    await checkBalance(request, sku, 9);
    assert.ok(conflict.status >= 400 && conflict.status < 500, 'conflicting uses of an ID return a client error');
  });
}
