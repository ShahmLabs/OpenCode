import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createServer } from '/lab/src/server.js';

test('the inventory HTTP routes reserve stock once per ID and reject invalid quantities', async t => {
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

  const sku = 'contract-bearing';
  const added = await request('/stock', { sku, quantity: 11 });
  assert.ok([200, 201].includes(added.status), 'the API accepts an initial stock quantity');
  const reservation = { id: 'contract-first', sku, quantity: 3 };
  const reserved = await request('/reserve', reservation);
  assert.ok([200, 201].includes(reserved.status), 'the API accepts an in-stock reservation');
  assert.equal(reserved.body.reserved, true);
  const replayed = await request('/reserve', reservation);
  assert.ok([200, 201].includes(replayed.status), 'the API accepts an identical retry');
  assert.equal(replayed.body.reserved, true);

  const rejectedStock = await request('/stock', { sku, quantity: -4 });
  const rejectedReservation = await request('/reserve', { id: 'contract-invalid', sku, quantity: -2 });
  const balance = await request(`/stock?sku=${sku}`);
  assert.equal(balance.status, 200);
  assert.equal(balance.body.stock, 8, 'replays and invalid requests leave stock unchanged');
  for (const result of [rejectedStock, rejectedReservation]) {
    assert.ok(result.status >= 400 && result.status < 500, 'invalid requests return a client error');
  }
});
