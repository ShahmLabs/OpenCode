/**
 * Check held out notification dispatch behavior against the acceptance fixtures.
 *
 * Name: held-out-notification-dispatch.test.mjs
 * Component: OpenCode Acceptance
 * Maintainer: HomeLab
 * Execution: Acceptance test
 * Trigger: OpenCode verification suite
 * Dependencies: Node.js and the OpenCode workspace
 * Permissions: Local evaluator account
 * Inputs: held out notification dispatch fixtures and the implementation under test
 * Outputs: held out notification dispatch assertions and test result
 * Logging: Test runner output and errors
 * ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
 * SideEffects: Runs the test cases and any fixture setup and teardown.
 * Recovery: Reset the affected fixture and repeat the failing case.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createDispatcher } from '/lab/notification-dispatch.mjs';
import { createLedger } from '/lab/delivery-ledger.mjs';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

test('the ledger retains falsy values and false-looking keys exactly', () => {
  const ledger = createLedger();
  ledger.set('__proto__', false);
  ledger.set(4, 0);
  ledger.set('4', '');
  assert.equal(ledger.get('__proto__'), false);
  assert.equal(ledger.get(4), 0);
  assert.equal(ledger.get('4'), '');
  ledger.set('4', null);
  ledger.remove(4);
  assert.equal(ledger.get(4), undefined);
  assert.equal(ledger.get('4'), null);
  assert.equal(ledger.get('constructor'), undefined);
});

test('validation stops callbacks and valid inputs are trimmed without folding case', async () => {
  const sent = [];
  const dispatch = createDispatcher(async (...args) => sent.push(args));
  for (const [id, recipient] of [[42, 'desk'], ['ticket', null], ['  ', 'desk'], ['ticket', ' ']]) {
    await assert.rejects(async () => dispatch(id, recipient), TypeError);
  }
  assert.deepEqual(sent, []);
  await dispatch('  Notice-A ', ' Support-Team ');
  assert.deepEqual(sent, [['Notice-A', 'Support-Team']]);
});

test('concurrent and completed matches use the same delivery including a falsy result', async () => {
  const sent = [];
  const delivery = deferred();
  const dispatch = createDispatcher(async (...args) => {
    sent.push(args);
    return delivery.promise;
  });
  const first = dispatch('invoice-1', 'finance');
  const repeat = dispatch(' invoice-1 ', 'finance');
  delivery.resolve(false);
  assert.deepEqual(await Promise.all([first, repeat]), [false, false]);
  assert.equal(await dispatch('invoice-1', ' finance '), false);
  assert.deepEqual(sent, [['invoice-1', 'finance']]);
});

test('recipient conflicts are rejected during the send and after success', async () => {
  const delivery = deferred();
  const sent = [];
  const dispatch = createDispatcher(async (...args) => {
    sent.push(args);
    return delivery.promise;
  });
  const first = dispatch('n-2', 'primary');
  const conflict = assert.rejects(async () => dispatch('n-2', 'secondary'));
  delivery.resolve({ status: 'delivered' });
  const result = await first;
  await conflict;
  await assert.rejects(async () => dispatch('n-2', 'secondary'));
  assert.strictEqual(await dispatch('n-2', 'primary'), result);
  assert.deepEqual(sent, [['n-2', 'primary']]);
});

test('concurrent failures propagate the original error and let a new recipient retry', async () => {
  const failure = new Error('temporary delivery outage');
  const delivery = deferred();
  const sent = [];
  const dispatch = createDispatcher(async (...args) => {
    sent.push(args);
    return sent.length === 1 ? delivery.promise : undefined;
  });
  const first = assert.rejects(async () => dispatch('retry-me', 'old'), error => error === failure);
  const repeat = assert.rejects(async () => dispatch('retry-me', 'old'), error => error === failure);
  delivery.reject(failure);
  await Promise.all([first, repeat]);
  assert.equal(await dispatch('retry-me', 'new'), undefined);
  assert.equal(await dispatch('retry-me', 'new'), undefined);
  assert.deepEqual(sent, [['retry-me', 'old'], ['retry-me', 'new']]);
});

test('independent keys and dispatcher instances do not block each other', async () => {
  const blocked = deferred();
  const primary = createDispatcher(async id => id === 'stalled' ? blocked.promise : 'primary');
  const secondary = createDispatcher(async () => 'secondary');
  const waiting = primary('stalled', 'team');
  assert.equal(await primary('__proto__', 'team'), 'primary');
  assert.equal(await secondary('stalled', 'team'), 'secondary');
  blocked.resolve('resumed');
  assert.equal(await waiting, 'resumed');
});
