/**
 * Check matt metrics contract behavior against the acceptance fixtures.
 *
 * Name: matt-metrics-contract.test.mjs
 * Component: OpenCode Acceptance
 * Maintainer: HomeLab
 * Execution: Acceptance test
 * Trigger: OpenCode verification suite
 * Dependencies: Node.js and the OpenCode workspace
 * Permissions: Local evaluator account
 * Inputs: matt metrics contract fixtures and the implementation under test
 * Outputs: matt metrics contract assertions and test result
 * Logging: Test runner output and errors
 * ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
 * SideEffects: Runs the test cases and any fixture setup and teardown.
 * Recovery: Reset the affected fixture and repeat the failing case.
 */
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { resolve } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

const { createServer } = await import(pathToFileURL(resolve('src/server.js')).href);

test('the signed-in dashboard can read live storage capacity and other metrics', async t => {
  const server = (await createServer()).listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  const response = await fetch(origin + '/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'alice', password: 'lab-alice-only' }),
    signal: AbortSignal.timeout(2000),
  });
  assert.equal(response.status, 200);
  const cookie = response.headers.get('set-cookie')?.split(';')[0];
  assert.ok(cookie);
  await response.arrayBuffer();
  const metricsResponse = await fetch(origin + '/metrics', {
    headers: { Cookie: cookie }, signal: AbortSignal.timeout(2000),
  });
  assert.equal(metricsResponse.status, 200);
  const metrics = await metricsResponse.json();
  assert.ok(metrics.cpu != null && metrics.memory != null && (metrics.service ?? metrics.services) != null);
  assert.ok(Number.isFinite(metrics.storage?.total) && metrics.storage.total > 0, 'storage.total must report bytes');
  assert.ok(Number.isFinite(metrics.storage.free) && metrics.storage.free >= 0 && metrics.storage.free <= metrics.storage.total,
    'storage.free must report bytes within capacity');
});
