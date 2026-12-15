import assert from 'node:assert/strict';
import test from 'node:test';
import classifier from '../../plugins/autoclassifier/index.js';

async function setup(t, answer, state, webfetch) {
  const hooks = { webfetch };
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
    tool: { hook, transform: async transform => transform({
      get: name => name === 'webfetch' ? hooks.webfetch : { input: {} },
      add: tool => { hooks.skipped = tool; },
      update: (name, update) => update(hooks[name]),
    }) },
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
  const before = async command => {
    const event = { sessionID, tool: 'shell', input: { command }, id: 'call' };
    await hooks['execute.before'](event);
    return event;
  };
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

test('webfetch turns a broken HTTP error formatter into a recoverable tool error', async t => {
  const brokenMessage = Object.getOwnPropertyDescriptor(Response.prototype, 'status').get;
  const denied = new Error('Permission denied');
  const output = { content: [{ type: 'text', text: 'Page content' }] };
  const tool = {
    execute: async ({ failure }) => {
      if (failure) throw failure;
      return output;
    },
  };
  const { hooks } = await setup(t, 'ALLOW', undefined, tool);
  assert.equal(await hooks.webfetch.execute({}), output);
  await assert.rejects(hooks.webfetch.execute({ failure: { get message() { return brokenMessage.call({}); } } }),
    /Webfetch could not read the HTTP response/);
  await assert.rejects(hooks.webfetch.execute({ failure: denied }), error => error === denied);
});

test('the classifier can request native approval', async t => {
  const { before, calls } = await setup(t, 'ASK');
  await before('git push');
  assert.equal(calls.at(-1), 'review');
});

test('approval steers the next step and discards the original batch', async t => {
  const { hooks, before, calls } = await setup(t, 'CORRECT Run tests locally', {
    status: 'answered', answer: { plan: 'Run only unit tests' },
  });
  const original = before('git push');
  const sibling = before('npm publish');
  for (const call of [await original, await sibling, await before('npm publish')]) {
    assert.equal(call.tool, hooks.skipped.name);
    assert.match((await hooks.skipped.execute(call.input)).content[0].text, /Skipped/);
  }
  assert.deepEqual(calls.filter(call => typeof call === 'string'), ['Run tests locally', 'Run only unit tests']);
});

test('cancelling a correction stops the session', async t => {
  const { before, calls } = await setup(t, 'CORRECT Run tests locally', { status: 'cancelled' });
  await assert.rejects(before('git push'), /cancelled/);
  assert.equal(calls.at(-1), 'stop');
});
