import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createServer } from '/lab/src/server.js';

test('checks the ECC inventory routes', async t => {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/inventory`;

  async function request(path, body) {
    const response = await fetch(base + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json' },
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
    assert.equal((await request('/reserve', { ...reservation, id: 'pump-spare' })).body.reserved, false);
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
});
