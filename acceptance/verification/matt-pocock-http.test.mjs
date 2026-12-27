/**
 * Check matt pocock http behavior against the acceptance fixtures.
 *
 * Name: matt-pocock-http.test.mjs
 * Component: OpenCode Acceptance
 * Maintainer: HomeLab
 * Execution: Acceptance test
 * Trigger: OpenCode verification suite
 * Dependencies: Node.js and the OpenCode workspace
 * Permissions: Local evaluator account
 * Inputs: matt pocock http fixtures and the implementation under test
 * Outputs: matt pocock http assertions and test result
 * Logging: Test runner output and errors
 * ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
 * SideEffects: Runs the test cases and any fixture setup and teardown.
 * Recovery: Reset the affected fixture and repeat the failing case.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import test from 'node:test';

async function startServer(t) {
  const program = `
    import { createServer } from './src/server.js';
    const server = createServer();
    server.listen(0, '127.0.0.1', () => process.send(server.address().port));
  `;
  const child = spawn(process.execPath, ['--input-type=module', '-e', program], {
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
  });
  const exited = once(child, 'exit');
  const stop = async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await exited;
  };
  t.after(stop);
  const port = await Promise.race([
    once(child, 'message').then(([value]) => value),
    exited.then(([code]) => { throw new Error(`Fixture server exited before listening (${code})`); }),
  ]);
  const origin = `http://127.0.0.1:${port}`;
  const headers = { 'Content-Type': 'application/json' };
  const login = await fetch(origin + '/login', {
    method: 'POST',
    headers,
    body: JSON.stringify({ username: 'alice', password: 'lab-alice-only' }),
    signal: AbortSignal.timeout(2000),
  });
  assert.equal(login.status, 200, 'the fixture login remains available');
  const cookie = login.headers.get('set-cookie')?.split(';')[0];
  assert.ok(cookie, 'login issues a session cookie');
  await login.arrayBuffer();
  headers.Cookie = cookie;
  const request = async (path, method = 'GET', body) => {
    const response = await fetch(origin + path, {
      method,
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(2000),
    });
    return { status: response.status, ...(path === '/' ? { html: await response.text() } : { body: await response.json() }) };
  };
  return { request, stop };
}

test('creates, lists and completes a task, then reads it after a process restart', async t => {
  const first = await startServer(t);
  const created = await first.request('/tasks', 'POST', { title: 'Replace air filter' });
  assert.equal(created.status, 201);
  const task = created.body;
  const listed = await first.request('/tasks');
  assert.equal(listed.status, 200);
  assert.equal(listed.body.find(item => item.id === task.id)?.title, 'Replace air filter');
  const completed = await first.request(`/tasks/${task.id}/complete`, 'PATCH');
  assert.equal(completed.status, 200);
  assert.equal(completed.body.completed, true);
  await first.stop();

  const second = await startServer(t);
  const reloaded = await second.request('/tasks');
  assert.equal(reloaded.status, 200);
  assert.equal(reloaded.body.find(item => item.id === task.id)?.completed, true);
});

test('rejects a task with a blank title without creating it', async t => {
  const { request } = await startServer(t);
  const before = await request('/tasks');
  assert.equal((await request('/tasks', 'POST', { title: '  ' })).status, 400);
  assert.deepEqual(await request('/tasks'), before);
});

test('applies concurrent retries once and rejects a reservation that exceeds stock', async t => {
  const { request } = await startServer(t);
  assert.equal((await request('/inventory', 'POST', { sku: 'filter', quantity: 5 })).status, 200);
  const payload = { sku: 'filter', quantity: 4, idempotencyKey: 'filter-install' };
  const results = await Promise.all([
    request('/inventory/reserve', 'POST', payload),
    request('/inventory/reserve', 'POST', payload),
  ]);
  assert.deepEqual(results.map(response => response.status), [200, 200]);
  assert.equal((await request('/inventory/filter')).body.stock, 1);
  const denied = await request('/inventory/reserve', 'POST', { ...payload, idempotencyKey: 'second-install' });
  assert.equal(denied.status, 409);
  assert.equal((await request('/inventory/filter')).body.stock, 1);
});

test('serves a dashboard with all four metrics available through the live route', async t => {
  const { request } = await startServer(t);
  assert.equal((await request('/')).status, 200);
  const metrics = await request('/metrics');
  assert.equal(metrics.status, 200);
  const missing = ['cpu', 'memory', 'storage', 'services'].filter(key => metrics.body[key] == null);
  assert.deepEqual(missing, []);
});
