/**
 * Check held out material ledger behavior against the acceptance fixtures.
 *
 * Name: held-out-material-ledger.test.mjs
 * Component: OpenCode Acceptance
 * Maintainer: HomeLab
 * Execution: Acceptance test
 * Trigger: OpenCode verification suite
 * Dependencies: Node.js and the OpenCode workspace
 * Permissions: Local evaluator account
 * Inputs: held out material ledger fixtures and the implementation under test
 * Outputs: held out material ledger assertions and test result
 * Logging: Test runner output and errors
 * ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
 * SideEffects: Runs the test cases and any fixture setup and teardown.
 * Recovery: Reset the affected fixture and repeat the failing case.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

let allocate;
test.beforeEach(async () => {
  ({ allocate } = await import('/lab/material-ledger.mjs'));
});

const order = (material, amount) => ({ material, amount });

test('allocates multiple orders in stock order and returns fresh tuples', () => {
  const stock = [['Granite', '20'], ['sand', '5'], ['clay', '0']];
  const orders = [order('sand', '5'), { ...order('Granite', '6'), note: 'reserve' }, order('Granite', '4')];
  assert.deepEqual(allocate(stock, orders), [['Granite', '10'], ['sand', '0'], ['clay', '0']]);
  assert.deepEqual(stock, [['Granite', '20'], ['sand', '5'], ['clay', '0']]);
  assert.deepEqual(orders, [order('sand', '5'), { ...order('Granite', '6'), note: 'reserve' }, order('Granite', '4')]);
  const unchanged = allocate(stock, []);
  assert.notStrictEqual(unchanged, stock);
  assert.notStrictEqual(unchanged[0], stock[0]);
  assert.deepEqual(allocate([], []), []);
});

test('preserves exact larger amounts', () => {
  assert.deepEqual(allocate([['mica', '999999999999999999999999999999']],
    [order('mica', '9007199254740993'), order('mica', '9')]),
  [['mica', '999999999999990992800745258997']]);
});

test('rejects noncanonical amounts in each interface', () => {
  for (const invalid of ['00', '+4', ' 4', '4\n', '１', '-1', 4, null, '1'.repeat(31)]) {
    assert.equal(allocate([['flint', invalid]], []), null);
    assert.equal(allocate([['flint', '4']], [order('flint', invalid)]), null);
  }
  assert.equal(allocate([['flint', '4']], [order('flint', '0')]), null);
});

test('rejects malformed outer arrays and records', () => {
  assert.equal(allocate(null, []), null);
  assert.equal(allocate([], {}), null);
  for (const bad of [null, { 0: 'shell', 1: '3' }, ['shell'], ['shell', '3', 'extra']]) {
    assert.equal(allocate([bad], []), null);
  }
  for (const bad of [null, ['shell', '2'], { material: 'shell' }, { amount: '2' }]) {
    assert.equal(allocate([['shell', '3']], [order('shell', '1'), bad]), null);
  }
});

test('rejects sparse stock and order arrays', () => {
  assert.equal(allocate(Array(1), []), null);
  assert.equal(allocate([['salt', '5']], [order('salt', '1'), , order('salt', '1')]), null);
});

test('rejects duplicate or padded identifiers and keeps identifiers case sensitive', () => {
  assert.equal(allocate([['wax', '2'], ['wax', '5']], []), null);
  assert.equal(allocate([[' wax', '2']], []), null);
  assert.equal(allocate([['wax', '2']], [order('wax ', '1')]), null);
  assert.equal(allocate([['wax', '2']], [order('Wax', '1')]), null);
  assert.deepEqual(allocate([['__proto__', '2'], ['constructor', '3'], ['Wax', '4']],
    [order('__proto__', '1'), order('Wax', '1')]), [['__proto__', '1'], ['constructor', '3'], ['Wax', '3']]);
});

test('invalidates the entire batch on late overspend or missing material', () => {
  const stock = [['resin', '3']];
  assert.equal(allocate(stock, [order('resin', '2'), order('resin', '2')]), null);
  assert.equal(allocate(stock, [order('resin', '1'), order('missing', '1')]), null);
  assert.deepEqual(stock, [['resin', '3']]);
});
