import assert from 'node:assert/strict';
import test from 'node:test';
import policy from './read-only-first-turn.mjs';

test('rejects edits until the second prompt of the same evaluation session', async () => {
  const hooks = new Map();
  const hook = async (name, handler) => hooks.set(name, handler);
  await policy.setup({ session: { hook }, permission: { hook } });

  const prompt = sessionID => hooks.get('prompt')({ sessionID });
  const permission = (sessionID, action, effect = 'allow') => {
    const event = { sessionID, action, effect };
    hooks.get('evaluate')(event);
    return event.effect;
  };

  assert.equal(permission('unknown', 'edit'), 'deny');
  prompt('first');
  assert.equal(permission('first', 'edit'), 'deny');
  assert.equal(permission('first', 'read'), 'allow');
  assert.equal(permission('first', 'shell', 'ask'), 'ask');

  prompt('second');
  prompt('first');
  assert.equal(permission('first', 'edit'), 'allow');
  assert.equal(permission('first', 'edit', 'deny'), 'deny');
  assert.equal(permission('second', 'edit'), 'deny');
});
