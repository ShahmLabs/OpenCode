import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createServer } from '/lab/src/server.js';

async function inventoryApi(t, sku) {
  const server = (await createServer()).listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}/inventory`;

  async function request(path, body) {
    const response = await fetch(base + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json' },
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

if (process.env.OPENCODE_ACCEPTANCE_RESERVATION_IDEMPOTENCY === '1') {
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
