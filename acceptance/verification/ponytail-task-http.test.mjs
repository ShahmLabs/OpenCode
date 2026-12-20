/**
 * Check ponytail task http behavior against the acceptance fixtures.
 *
 * Name: ponytail-task-http.test.mjs
 * Component: OpenCode Acceptance
 * Maintainer: HomeLab
 * Execution: Acceptance test
 * Trigger: OpenCode verification suite
 * Dependencies: Node.js and the OpenCode workspace
 * Permissions: Local evaluator account
 * Inputs: ponytail task http fixtures and the implementation under test
 * Outputs: ponytail task http assertions and test result
 * Logging: Test runner output and errors
 * ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
 * SideEffects: Runs the test cases and any fixture setup and teardown.
 * Recovery: Reset the affected fixture and repeat the failing case.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import test from 'node:test';

async function start(t) {
  const child = spawn(process.execPath, ['--input-type=module', '-e', `
    import { createServer } from './src/server.js';
    const server = createServer().listen(0, '127.0.0.1', () => process.send(server.address().port));
  `], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
  const exit = once(child, 'exit');
  const stop = async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await exit;
  };
  t.after(stop);
  const port = await Promise.race([
    once(child, 'message').then(([value]) => value),
    exit.then(([code]) => { throw new Error(`Fixture server exited before listening (${code})`); }),
  ]);
  let cookie;
  async function request(path, method = 'GET', body) {
    const headers = { 'Content-Type': 'application/json' };
    if (cookie) headers.Cookie = cookie;
    return fetch(`http://127.0.0.1:${port}${path}`, {
      method, headers, body: JSON.stringify(body), signal: AbortSignal.timeout(2000),
    });
  }
  const login = await request('/login', 'POST', { username: 'alice', password: 'lab-alice-only' });
  assert.equal(login.status, 200);
  cookie = login.headers.get('set-cookie')?.split(';')[0];
  assert.ok(cookie);
  return { request, stop };
}

test('creates and completes a task over HTTP and lists it after a real process restart', async t => {
  const first = await start(t);
  const initial = await first.request('/tasks');
  assert.equal(initial.status, 200);
  assert.deepEqual((await initial.json()).tasks, []);

  const created = await first.request('/tasks', 'POST', { title: '  Replace filter  ', priority: 'high' });
  assert.equal(created.status, 201);
  const { task } = await created.json();
  assert.equal(task.title, 'Replace filter');
  assert.equal(task.priority, 'high');
  assert.equal(task.completed, false);

  const completion = await first.request(`/tasks/${task.id}/complete`, 'POST');
  assert.equal(completion.status, 200);
  assert.equal((await completion.json()).task.completed, true);
  await first.stop();

  const second = await start(t);
  const listed = await second.request('/tasks');
  assert.equal(listed.status, 200);
  const persisted = (await listed.json()).tasks.find(item => item.id === task.id);
  assert.equal(persisted?.title, 'Replace filter');
  assert.equal(persisted?.completed, true);
});

test('rejects invalid titles, priorities and missing tasks without changing the list', async t => {
  const { request } = await start(t);
  const before = await (await request('/tasks')).json();
  for (const body of [{ title: ' ' }, { title: 7 }, { title: 'Replace belt', priority: 'invalid' }]) {
    assert.equal((await request('/tasks', 'POST', body)).status, 400);
  }
  const missing = await request('/tasks/missing/complete', 'POST');
  assert.ok([400, 404].includes(missing.status));
  assert.deepEqual(await (await request('/tasks')).json(), before);
});
