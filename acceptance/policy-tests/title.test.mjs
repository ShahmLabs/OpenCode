/**
 * Check title behavior against the acceptance fixtures.
 *
 * Name: title.test.mjs
 * Component: OpenCode Acceptance
 * Maintainer: HomeLab
 * Execution: Acceptance test
 * Trigger: OpenCode verification suite
 * Dependencies: Node.js and the OpenCode workspace
 * Permissions: Local evaluator account
 * Inputs: title fixtures and the implementation under test
 * Outputs: title assertions and test result
 * Logging: Test runner output and errors
 * ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
 * SideEffects: Runs the test cases and any fixture setup and teardown.
 * Recovery: Reset the affected fixture and repeat the failing case.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import plugin, { titleFor } from '../../plugins/deferred-title/index.js';

const offline = async () => { throw new Error('offline'); };
const prompt = text => [{ role: 'user', content: [{ type: 'text', text }] }];

test('offline titles handle URLs, attachments, ambiguous requests and secrets', async () => {
  const url = prompt('https://github.com/example/Weather/INSTALL.md?token=private');
  const first = await titleFor(url, null, offline);
  assert.equal(first, 'Weather installation guide');
  assert.notEqual(await titleFor(url, first, offline), first);
  assert.equal(await titleFor([], null, offline), 'New conversation');
  assert.equal(await titleFor(prompt('continue'), first, offline), first);
  assert.equal(await titleFor(prompt('password=private'), null, offline), 'New conversation');
  const files = [{ role: 'user', content: [{ type: 'file', filename: 'inventory.csv' }] }];
  assert.match(await titleFor(files, null, offline), /inventory/);
});

test('only the resident helper receives the task, with one bounded duplicate retry', async () => {
  const previous = 'Review inventory levels';
  let calls = 0;
  const request = async (url, options) => {
    if (url.endsWith('/ps')) return Response.json({ models: [{ name: 'qwen3.5:4b-q4_K_M' }] });
    assert.equal(JSON.parse(options.body).model, 'qwen3.5:4b-q4_K_M');
    return Response.json({ message: { content: ++calls === 1 ? previous : 'Weekly stock review' } });
  };
  assert.equal(await titleFor(prompt('Check current stock levels'), previous, request), 'Weekly stock review');
  assert.equal(calls, 2);
});

test('automatic titles leave standalone 4B idle and stale model epochs fall back without retrying', async () => {
  const models = [{ name: 'qwen3.5:4b-q4_K_M', residency_epoch: 719 }];
  const sent = [];
  const request = async (url, options) => {
    if (url.endsWith('/ps')) return Response.json({ awac_resident_epoch: true, models });
    sent.push(JSON.parse(options.body));
    return new Response(null, { status: 409 });
  };
  const title = 'Check current stock levels';
  const generate = () => titleFor(prompt(title), 'New conversation', request);
  assert.equal(await generate(), title);
  assert.equal(sent.length, 0);
  models.push({ name: 'DavidAU/Qwen3.8-27B-Turbo-Fable-Cold-Fusion:iq4_xs' });
  assert.equal(await generate(), title);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].awac_resident_epoch, 719);
  assert.equal(JSON.parse(sent[0].messages[1].content).initial, undefined);
  delete models[0].residency_epoch;
  assert.equal(await generate(), title);
  assert.equal(sent.length, 1);
});

test('the first regeneration after restart compares against the saved title', async t => {
  t.mock.method(globalThis, 'fetch', offline);
  let handler;
  const title = 'Check current stock levels';
  await plugin.setup({ session: { hook: (_, hook) => { handler = hook; }, get: async () => ({ title }) } });
  const event = { sessionID: 'session', model: { id: 'DavidAU/Qwen3.8-27B-Turbo-Fable-Cold-Fusion:iq4_xs' }, messages: prompt(title) };
  await handler(event);
  assert.notEqual(event.result, title);
  assert.match(event.result, /stock/);
});

test('vague openings wait for a meaningful prompt and respect an intervening rename', async t => {
  t.mock.method(globalThis, 'fetch', offline);
  const hooks = {};
  let title = 'New conversation';
  await plugin.setup({ session: { hook: (key, fn) => { hooks[key] = fn; },
    get: async () => ({ title }), update: async value => { title = value.title; } } });
  for (const rename of [false, true]) {
    title = 'New conversation';
    const sessionID = 'deferred';
    await hooks.title({ sessionID, model: { id: 'DavidAU/Qwen3.8-27B-Turbo-Fable-Cold-Fusion:iq4_xs' }, messages: prompt('continue') });
    hooks.prompt({ sessionID, prompt: { text: 'Review warehouse inventory levels' } });
    if (rename) title = 'Manual title';
    await hooks['experimental.idle']({ sessionID });
    assert.equal(title, rename ? 'Manual title' : 'Review warehouse inventory levels');
  }
});
