import assert from 'node:assert/strict';
import test from 'node:test';
import classifier from '../../plugins/autoclassifier/index.js';

async function setup(t, answer, state) {
  const hooks = {};
  const hook = async (name, fn) => { hooks[name] = fn; };
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    const { model, messages } = JSON.parse(options.body);
    assert.equal(model, 'active-model');
    assert.equal(messages.length, 2);
    assert.doesNotMatch(options.body, /unrelated history/);
    calls.push(JSON.parse(messages[1].content));
    return Response.json({ message: { content: answer } });
  });
  t.after(await classifier.setup({
    tool: { hook },
    permission: { hook, assert: async request => calls.push(request.action) },
    session: {
      hook,
      form: {
        create: async form => { calls.push(form.fields[0].default); return { id: 'form' }; },
        get: async () => ({ state }),
      },
      synthetic: async event => calls.push(event.text),
      interrupt: async () => calls.push('stop'),
    },
  }));
  const sessionID = 'session';
  hooks.prompt({ sessionID, prompt: { text: 'Test locally' } });
  const context = { sessionID, model: { id: 'active-model' }, system: [],
    messages: [{ role: 'user', content: [{ type: 'text', text: 'unrelated history' }] }] };
  hooks.context(context);
  const before = command => hooks['execute.before']({ sessionID, tool: 'shell', input: { command }, id: 'call' });
  return { hooks, calls, before, context };
}

test('only the classified call is allowed, preserving denials and Guardian escalation', async t => {
  const { hooks, calls, before, context } = await setup(t, 'ALLOW');
  await before('npm test');
  assert.equal(calls[0].goal, 'Test locally');
  const event = { action: 'shell', sessionID: 'session', source: { type: 'tool', id: 'call' } };
  function effect(overrides) {
    const request = { ...event, effect: 'ask', ...overrides };
    hooks.evaluate(request);
    return request.effect;
  }
  assert.equal(effect(), 'allow');
  assert.equal(effect({ effect: 'deny' }), 'deny');
  assert.equal(effect({ sessionID: 'other' }), 'ask');
  hooks['execute.after']({ sessionID: 'session', id: 'call' });
  assert.equal(effect(), 'ask');
  await before('git commit -m update');
  hooks.context(context);
  assert.match(context.system[0].text, /low risk/);
  await before('rm old.txt');
  assert.equal(calls.at(-1), 'review');
  await assert.rejects(before('git reset --hard HEAD'), /destructive/);
});

test('the classifier can request native approval', async t => {
  const { before, calls } = await setup(t, 'ASK');
  await before('git push');
  assert.equal(calls.at(-1), 'review');
});

test('approval steers the next step and discards the original batch', async t => {
  const { before, calls } = await setup(t, 'CORRECT Run tests locally', {
    status: 'answered', answer: { plan: 'Run only unit tests' },
  });
  await assert.rejects(before('git push'), /Plan corrected/);
  await assert.rejects(before('npm publish'), /review pending/);
  assert.deepEqual(calls.slice(1), ['Run tests locally', 'Run only unit tests']);
});

test('cancelling a correction stops the session', async t => {
  const { before, calls } = await setup(t, 'CORRECT Run tests locally', { status: 'cancelled' });
  await assert.rejects(before('git push'), /cancelled/);
  assert.equal(calls.at(-1), 'stop');
});
