/**
 * Check held out usage journal behavior against the acceptance fixtures.
 *
 * Name: held-out-usage-journal.test.mjs
 * Component: OpenCode Acceptance
 * Maintainer: HomeLab
 * Execution: Acceptance test
 * Trigger: OpenCode verification suite
 * Dependencies: Node.js and the OpenCode workspace
 * Permissions: Local evaluator account
 * Inputs: held out usage journal fixtures and the implementation under test
 * Outputs: held out usage journal assertions and test result
 * Logging: Test runner output and errors
 * ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
 * SideEffects: Runs the test cases and any fixture setup and teardown.
 * Recovery: Reset the affected fixture and repeat the failing case.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { importUsage } from '/lab/usage-journal.mjs';
import { createUsageStore } from '/lab/usage-store.mjs';

const event = (id, meter, units) => ({ id, meter, units });
const json = (id, meter, units) => JSON.stringify(event(id, meter, units));

test('streams fragments once, normalizes equivalent IDs and preserves precise totals', async () => {
  let starts = 0;
  const source = {
    async *[Symbol.asyncIterator]() {
      assert.equal(++starts, 1);
      const first = json(' e ', ' 10 ', '999999999999999999999999999999');
      yield ' \t\r\n' + first.slice(0, 12);
      yield first.slice(12) + '\r';
      yield '\n' + json('e', '10', '999999999999999999999999999999') + '\n';
      yield json('f', '10', '1') + '\n' + json('g', '2', '-1');
    },
  };
  const store = createUsageStore();
  assert.equal(await importUsage(source, store), 3);
  assert.deepEqual(store.snapshot(), [['10', '1000000000000000000000000000000'], ['2', '-1']]);
});

test('rejects malformed units, records and chunks without publishing a prefix', async () => {
  const valid = json('prefix', 'm', '1') + '\n';
  const malformed = [null, 0, '{', '[]', '{}', ...[0, '-0', '+1', '00', ' 1', '1 ', '１２', '1e2', '1'.repeat(31)].map(value => json('bad', 'm', value))];
  for (const last of malformed) {
    const store = createUsageStore();
    store.apply([event('baseline', 'm', 3n)]);
    await assert.rejects(importUsage([valid, last], store), TypeError, JSON.stringify(last));
    assert.deepEqual(store.snapshot(), [['m', '3']]);
  }
});

test('keeps pending import invisible and propagates an async advancement error by identity', async () => {
  const store = createUsageStore();
  const err = new Error('meter stream interrupted');
  async function* source() {
    yield json('prefix', 'm', '1') + '\n';
    assert.deepEqual(store.snapshot(), []);
    throw err;
  }
  await assert.rejects(importUsage(source(), store), received => received === err);
  assert.deepEqual(store.snapshot(), []);
  const acquisition = { [Symbol.asyncIterator]() { throw err; } };
  await assert.rejects(importUsage(acquisition, store), received => received === err);
});

test('validates direct store boundaries and rejects inherited fields', () => {
  const store = createUsageStore();
  const inherited = Object.create(event('ghost', 'm', 1n));
  const array = Object.assign([], event('array', 'm', 1n));
  for (const row of [null, array, inherited, event('x ', 'm', 1n), event('x', '', 1n), event('x', 'm', '1'), event('x', 'm', -(10n ** 30n))]) {
    assert.throws(() => store.apply([event('prefix', 'm', 1n), row]), TypeError);
    assert.deepEqual(store.snapshot(), []);
  }
});

test('prevents mutation of copied events or returned snapshots and retains zero balances', () => {
  const store = createUsageStore();
  const first = event('__proto__', 'constructor', 4n);
  assert.equal(store.apply([first, event('constructor', 'constructor', -4n)]), 2);
  first.id = 'mutated';
  first.units = 5n;
  const copy = store.snapshot();
  assert.deepEqual(copy, [['constructor', '0']]);
  copy[0][1] = 'wrong';
  copy.push(['extra', '0']);
  assert.equal(store.apply([event('__proto__', 'constructor', 4n)]), 0);
  assert.deepEqual(store.snapshot(), [['constructor', '0']]);
  assert.deepEqual(createUsageStore().snapshot(), []);
});

test('rolls back late conflicts and iterator failures, then allows reuse of discarded IDs', async () => {
  const store = createUsageStore();
  const first = event('a', 'm', 1n);
  const pending = event('b', 'm', 2n);
  store.apply([first]);
  assert.throws(() => store.apply([pending, event('a', 'm', 4n)]), RangeError);
  const err = { message: 'pagination failure' };
  function* broken() {
    yield pending;
    assert.deepEqual(store.snapshot(), [['m', '1']]);
    throw err;
  }
  assert.throws(() => store.apply(broken()), received => received === err);
  await assert.rejects(importUsage([json('b', 'm', '2') + '\n' + json('b', 'other', '2')], store), RangeError);
  assert.deepEqual(store.snapshot(), [['m', '1']]);
  assert.equal(store.apply([pending, pending]), 1);
  assert.deepEqual(store.snapshot(), [['m', '3']]);
});
