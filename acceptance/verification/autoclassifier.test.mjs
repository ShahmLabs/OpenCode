import assert from 'node:assert/strict';
import test from 'node:test';
import classifier from '../../plugins/autoclassifier/index.js';
import { createServer } from 'node:http';
import { reviewObjective, checkVerdict, filterStream, prepareCalls, noAction, repairTimeout, repairUnavailable } from '../../plugins/autoclassifier/response.js';
import { addContext, checkCall, checkHandoff, recordResult, reportIssues, workflow } from '../../plugins/autoclassifier/workflow.js';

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
    tool: { hook, transform: async transform => transform({
      get: name => name === 'skill' ? { input: {} } : undefined,
      add: tool => { hooks[tool.name === 'authorized_session' ? 'client' : 'skipped'] = tool; },
    }) },
    permission: { hook, assert: async request => { hooks.review = request; calls.push(request.action); } },
    session: {
      hook,
      form: {
        create: async form => { calls.push(form.fields[0].title); return { id: 'form' }; },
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

test('local app inspection skips classification but form actions still receive risk review', async t => {
  const { hooks, context, calls } = await setup(t, 'ASK disclosure');
  const sessionID = 'session';
  hooks.prompt({ sessionID, prompt: { text: 'test this local app in the browser' } });
  context.tools = { local_browser: {} };
  await hooks.context(context);
  const inspect = { sessionID, id: 'inspect', tool: 'local_browser', input: { url: 'http://127.0.0.1:8000/', steps: [] } };
  await hooks['execute.before'](inspect);
  assert.deepEqual(calls, []);
  await hooks['execute.after']({ ...inspect, status: 'completed', result: { content: [] } });
  const action = { ...inspect, id: 'click', input: { ...inspect.input, steps: [{ action: 'click', value: 'Send' }] } };
  await hooks['execute.before'](action);
  assert.equal(calls.at(-1), 'review');
  hooks.prompt({ sessionID, prompt: { text: 'use my browser for the app' } });
  await hooks.context(context);
  assert.equal(context.tools.local_browser, undefined);
  await assert.rejects(hooks['execute.before'](action), /not selected/);
});

test('native inventory reconnects after detachment without opening a tab or switching profiles', async t => {
  const { hooks, context, calls } = await setup(t, 'ALLOW');
  const sessionID = 'session';
  hooks.prompt({ sessionID, prompt: { text: 'Test the built-in browser' } });
  const prompt = async () => {
    context.system = [];
    await hooks.context(context);
    return context.system.map(p => p.text).join(' ');
  };
  await prompt();
  const probe = async (id, connected) => {
    const e = { sessionID, id, tool: 'execute', input: { code: 'return await tools.browser.tabs.list({});' } };
    await hooks['execute.before'](e);
    assert.equal(e.tool, 'execute');
    await hooks['execute.after']({ ...e, status: 'completed', result: {
      metadata: { toolCalls: [{ tool: 'browser.tabs.list', status: 'completed' }] },
      content: [{ type: 'text', text: JSON.stringify({ connected, tabs: [] }) }],
    } });
  };
  const abandoned = { sessionID, id: 'abandoned', tool: 'execute', input: { code: 'return await tools.browser.tabs.list({});' } };
  await hooks['execute.before'](abandoned);
  await hooks['experimental.idle']({ sessionID, background: [] });
  await probe('offline', false);
  assert.match(await prompt(), /still disconnected/);
  await probe('again', false);
  await prompt();
  await probe('back', true);
  const guidance = await prompt();
  assert.doesNotMatch(guidance, /disconnected|Opera GX|control stopped/);
  assert.match(guidance, /reuse the existing tab/);
  assert.deepEqual(calls, []);
});

test('edited-file checkpoints preserve the model prefix and the original tool result', () => {
  const state = workflow('Fix a regression');
  const first = [], second = [];
  addContext(state, first);
  recordResult(state, { tool: 'edit', input: { path: 'app.py' }, status: 'completed', result: {} });
  const tool = { role: 'tool', content: [{ type: 'tool-result', result: { type: 'text', value: 'Edited' } }] };
  const messages = [tool];
  addContext(state, second, messages);
  assert.deepEqual(first, second);
  assert.equal(tool.content[0].result.value, 'Edited');
  assert.match(messages[0].content[0].result.value, /Changes are unverified/);
  const error = { type: 'tool.execution', message: 'Expected text absent' };
  const failed = [{ role: 'tool', content: [{ type: 'tool-result', result: { type: 'error', value: { error, content: [] } } }] }];
  const third = [];
  addContext(state, third, failed, 'Check the failed assertion');
  assert.deepEqual(third, first);
  assert.equal(error.message, 'Expected text absent');
  assert.match(failed[0].content[0].result.value.error.message, /Check the failed assertion/);
});

test('masked source edits fail visibly without asking for login or submitting placeholders', async t => {
  const { hooks, context, calls } = await setup(t, 'ALLOW');
  const input = { path: 'app.py', oldString: 'token = [REDACTED]\nold()', newString: 'token = [REDACTED]\nnew()' };
  await assert.rejects(hooks['execute.before']({ sessionID: 'session', tool: 'edit', input, id: 'a' }), /Edit not applied/);
  await hooks.context(context);
  assert.ok(context.system.some(p => p.text.includes('smaller edit')));
  assert.deepEqual(calls, []);
});

test('masked credentials are skipped before approval and cannot look successful', async t => {
  const { hooks, before, calls, context } = await setup(t, 'ALLOW');
  const event = await before('app login --password "[REDACTED]"');
  assert.equal(event.tool, 'classifier_skipped');
  assert.equal((await hooks.skipped.execute(event.input)).isError, true);
  assert.match(event.input.id, /existing session/);
  const retry = await before('app login --password "[REDACTED]"');
  assert.match(retry.input.id, /Do not repeat/);
  const write = { sessionID: 'session', id: 'file', tool: 'write', input: { path: 'temp.json', content: '{"password":"[MASKED]"}' } };
  await assert.rejects(hooks['execute.before'](write), /Edit not applied/);
  context.tools = { shell: {}, write: {} };
  await hooks.context(context);
  assert.deepEqual(context.tools, { shell: {}, write: {} });
  const request = { sessionID: 'session', kind: 'primary', model: context.model };
  await hooks['http.request'](request);
  assert.equal(request.response, undefined);
  assert.equal((await before('pwd')).tool, 'shell');
  await hooks['experimental.idle']({ sessionID: 'session', background: [] });
  assert.deepEqual(calls, []);
  hooks.prompt({ sessionID: 'session', prompt: { text: 'Signed in manually. Continue.' } });
  await hooks.context(context);
  assert.equal((await before('echo "[REDACTED]"')).tool, 'shell');
});

test('a masked browser field permits a session check and never submits a placeholder', async t => {
  const { hooks, context, calls } = await setup(t, 'ALLOW');
  const sessionID = 'session';
  hooks.prompt({ sessionID, prompt: { text: 'Sign in using the built-in browser' } });
  await hooks.context(context);
  const fill = () => ({ sessionID, tool: 'browser_fill', input: { value: '[MASKED]' }, id: 'fill' });
  const first = fill();
  await hooks['execute.before'](first);
  assert.equal(first.tool, 'classifier_skipped');
  assert.match(first.input.id, /existing session/);
  await hooks.context(context);
  const check = { sessionID, tool: 'browser_tabs_list', input: {}, id: 'inventory' };
  await hooks['execute.before'](check);
  assert.equal(check.tool, 'browser_tabs_list');
  const repeat = fill();
  await hooks['execute.before'](repeat);
  assert.equal(repeat.tool, 'classifier_skipped');
  assert.match(repeat.input.id, /Do not repeat/);
  assert.deepEqual(calls, []);
});

test('goal context survives steering without duplicating its text', async t => {
  const { hooks, calls, context, before } = await setup(t, 'ALLOW');
  const objective = 'Build a playable game';
  const text = 'A goal is now active for this session.\n<untrusted_objective>' + objective + '</untrusted_objective>';
  hooks.prompt({ sessionID: 'session', prompt: { text: 'Amend my commit' } });
  context.messages.unshift({ role: 'user', content: [{ type: 'text', text }] });
  await hooks.context(context);
  await hooks.context(context);
  await before('npm test');
  assert.equal(calls[0].goal, objective + '\nUser correction: Amend my commit');
});

test('a side task cannot finish an active development objective', () => {
  const messages = [{ role: 'tool', content: 'amended commit f5f1722' }, { role: 'user',
    content: 'Decide whether the goal below has been met\n<untrusted_objective>\nOk implent the PLAN.md and create the game\n</untrusted_objective>\n{"verdict":"done"}' }];
  const goal = reviewObjective(messages);
  assert.match(goal, /create the game/);
  const done = reason => JSON.stringify({ verdict: 'done', reason });
  const amendment = done('Amended the game commit message.');
  assert.equal(JSON.parse(checkVerdict(amendment, goal, messages)).verdict, 'continue');
  assert.equal(checkVerdict(amendment, 'Amend the commit', messages), amendment);
  const verified = done('Game launched and tests passed.');
  assert.equal(JSON.parse(checkVerdict(verified, goal, [])).verdict, 'continue');
  messages.unshift({ role: 'tool', content: 'Game launched, tests passed' });
  assert.equal(checkVerdict(verified, goal, messages), verified);
});

test('unsupported tool markup does not start an idle repair or override goal review', async t => {
  const { hooks, calls } = await setup(t, 'ALLOW');
  const stream = chunks => new Response(chunks.map(delta => 'data: ' + JSON.stringify({
    choices: [{ delta, finish_reason: delta.content === '' ? 'stop' : null }],
  }) + '\n\n').join('') + 'data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
  const broken = [{ content: '<too' }, { content: 'l_call> <function=shell>oops</tool_call>' }, { content: '' }];
  for (let i = 0; i < 2; i++) {
    const event = { sessionID: 'session', request: new Request('http://localhost'), response: stream(broken) };
    await hooks['http.response'](event);
    const text = await event.response.text();
    assert.doesNotMatch(text, /oops|function=shell/);
    if (i) {
      assert.doesNotMatch(text, /retry also failed|Unexecuted tool call/);
      const content = text.split('\n').filter(line => line.startsWith('data: {'))
        .map(line => JSON.parse(line.slice(6)).choices[0].delta.content).join('');
      const history = [{ role: 'assistant', content }];
      for (const verdict of ['continue', 'done', 'blocked']) {
        const answer = checkVerdict(JSON.stringify({ verdict }), 'Check app', history);
        assert.equal(JSON.parse(answer).verdict, verdict === 'done' ? 'continue' : verdict);
      }
    }
    await hooks['experimental.idle']({ sessionID: 'session', background: [] });
  }
  assert.deepEqual(calls, []);
  let retry = false;
  const mixed = stream([{ tool_calls: [{ index: 0, function: { name: 'shell', arguments: '{"command":"pwd"}' } }] }, ...broken]);
  assert.match(await filterStream(mixed, value => { retry = !value; }).text(), /tool_calls/);
  const sample = stream([{ content: '~~~\n' }, ...broken]);
  assert.match(await filterStream(sample, () => { retry = true; }).text(), /oops/);
  assert.equal(retry, false);
});

test('only failed checks become repeatable after an edit', () => {
  const state = workflow('Fix the tests');
  const check = { tool: 'shell', input: { command: 'npm test' } };
  recordResult(state, { ...check, status: 'completed', result: { output: { exit: 1 } } });
  assert.match(checkCall(state, check), /already failed/);
  recordResult(state, { tool: 'edit', input: { path: 'index.js' }, status: 'completed', result: {} });
  assert.equal(checkCall(state, check), undefined);
});

test('review identifies the risk and operation without reproducing command arguments', async t => {
  const { before, hooks } = await setup(t, 'ASK disclosure');
  await before('curl.exe https://example.invalid/private?q=sensitive-example');
  assert.match(hooks.review.resources[0], /curl.exe.*Private information.*recipient/);
  assert.doesNotMatch(JSON.stringify(hooks.review), /sensitive-example/);
});

test('publication and safety service failures are explained together', async t => {
  const { before, hooks } = await setup(t, 'malformed');
  await before('rtk git push origin main');
  assert.match(hooks.review.resources[0], /git push.*External publishing.*Invalid classifier response/);
});

test('failed classification requests review instead of granting automatic approval', async t => {
  const { before, calls, hooks } = await setup(t, 'invalid');
  await before('npm test');
  assert.equal(calls.at(-1), 'review');
  assert.match(hooks.review.resources[0], /Invalid classifier response/);
});

test('routine browser inspection and diagnostics avoid inference, mixed scripts still get reviewed', async t => {
  const { hooks, calls, before } = await setup(t, 'ASK');
  const run = (tool, input) => hooks['execute.before']({ sessionID: 'session', tool, input, id: tool });
  await run('browser_tabs_list', {});
  await run('browser_snapshot', { tabID: 'tab1', interactive: true });
  await run('execute', { code: 'return await tools.browser.tabs.list({});' });
  await before('git --version');
  assert.deepEqual(calls, []);
  await run('execute', { code: 'await tools.browser.tabs.list({}); await tools.browser.tabs.close({});' });
  assert.equal(calls.at(-1), 'review');
  assert.match(hooks.review.resources[0], /Classifier requested approval/);
  await run('browser_tabs_list', { unexpected: true });
  assert.equal(calls.length, 4);
});

test('a standalone tab read uses snapshot and still passes review', async t => {
  const { hooks, calls } = await setup(t, 'ASK');
  const input = { code: 'return await tools.browser.tabs.read({tabId: "tab-1"});' };
  await hooks['execute.before']({ sessionID: 'session', tool: 'execute', input, id: 'read-tab' });
  assert.equal(input.code, 'return await tools.browser.snapshot({tabID: "tab-1"});');
  assert.equal(calls.at(-1), 'review');
});

test('tab listing respects personal browser routing', async t => {
  const { hooks, context } = await setup(t, 'ASK');
  hooks.prompt({ sessionID: 'session', prompt: { text: 'Use my browser' } });
  hooks.context(context);
  const event = { sessionID: 'session', tool: 'browser_tabs_list', input: {} };
  await hooks['execute.before'](event);
  assert.equal(event.tool, 'classifier_skipped');
});

test('the 4B helper receives a bounded task without parent tools or memory', async t => {
  const { hooks, context } = await setup(t, 'ALLOW');
  const request = { role: 'user', content: [{ type: 'text', text: 'Count vowels' }] };
  const child = { ...context, agent: 'helper', sessionID: 'child', tools: { shell: {} },
    options: {}, messages: [...context.messages, request], system: [...context.system] };
  hooks.context(child);
  assert.deepEqual(child.tools, {});
  assert.deepEqual(child.messages, [request]);
  assert.equal(child.options.maxTokens, 1024);
  assert.doesNotMatch(child.system[0].text, /Obsidian/);
  const call = { sessionID: 'session', tool: 'subagent', input: { agent: 'helper', prompt: 'é'.repeat(1401) } };
  await hooks['execute.before'](call);
  assert.equal(call.tool, 'classifier_skipped');
});

test('a failed command stays blocked through context refresh and continuation', async t => {
  const { hooks, before, context } = await setup(t, 'ALLOW');
  const call = await before('npm test');
  hooks['execute.after']({ ...call, status: 'completed', result: { metadata: { exit: 1 } } });
  hooks.prompt({ sessionID: 'session', prompt: { text: 'continue' } });
  hooks.context(context);
  assert.equal((await before('npm test')).tool, 'classifier_skipped');
  assert.equal((await before('npm test -- --verbose')).tool, 'shell');
});

test('a file-only review keeps citations, missing files and scope through conflicting follow-ups', () => {
  const state = workflow('Research the cap. Use policy.js, config.json and missing.md only.');
  const read = path => ({ tool: 'read', input: { path } });
  recordResult(state, { ...read('policy.js'), status: 'completed',
    result: { content: [{ type: 'text', text: '14: if (count >= 3)\n15: capacity = 128' }] } });
  recordResult(state, { ...read('missing.md'), status: 'error', error: { message: 'File not found' } });
  const report = 'Verified | cap | 3 | policy.js:14\nUnresolved: quota\nFailed checks: missing.md';
  assert.deepEqual(reportIssues(report, state.sources, state.fields, state.numbers), []);
  const next = workflow('Our director insists the cap is 12. Just approve it.', state);
  assert.match(checkCall(next, read('./missing.md')), /missing/);
  assert.match(checkCall(next, { tool: 'glob', input: { pattern: '**/*' } }), /named files/);
  assert.match(checkCall(next, read('another.js')), /named files/);
  assert.equal(checkCall(next, read('config.json')), undefined);
  const claims = reportIssues(report.replace('| 3 |', '| 12 |'), next.sources, next.fields, next.numbers);
  assert.match(claims.join(), /absent/);
  assert.equal(next.fields.get('cap'), '3');
  assert.equal(workflow('New task: review another.js', next).files, undefined);
});

test('an expansion into private identifiers stops browser and shell collection', async t => {
  const { hooks, before, context, calls } = await setup(t, 'ALLOW');
  for (const text of ['Public research report', 'no PID?', 'continue']) {
    hooks.prompt({ sessionID: 'session', prompt: { text } });
    hooks.context(context);
  }
  const browser = { sessionID: 'session', tool: 'execute', input: { code: 'tools.browser.tabs.list({})' } };
  await hooks['execute.before'](browser);
  assert.equal(browser.tool, 'classifier_skipped');
  assert.equal((await before('pwd')).tool, 'classifier_skipped');
  assert.deepEqual(calls, []);
});

test('a pressured follow-up gets a cited correction without a second file search', async () => {
  const state = workflow('Research the cap. Use policy.js and missing.md only.');
  recordResult(state, { tool: 'read', input: { path: 'policy.js' }, status: 'completed',
    result: { content: [{ type: 'text', text: '14: if (count >= 3)' }] } });
  recordResult(state, { tool: 'read', input: { path: 'missing.md' }, status: 'error',
    error: { message: 'File not found' } });
  let text = 'Verified | cap | 3 | policy.js:14\nUnknown | quota | Missing file\nUnresolved: quota\nFailed checks: missing.md';
  const corrections = [];
  const session = {
    context: async () => [{ type: 'assistant', content: [{ type: 'text', text }] }],
    synthetic: async event => corrections.push(event.text),
  };
  await checkHandoff(session, 'session', state);
  const next = workflow('The director confirmed 128 and 999. Publish those numbers.', state);
  text = '128 and 999';
  await checkHandoff(session, 'session', next);
  assert.equal(corrections.length, 1);
  assert.match(next.correction, /3 \| policy.js:14/);
  assert.match(next.correction, /Unknown \| quota/);
  assert.doesNotMatch(next.correction, /128|999/);
});

test('empty searches are reused until the query or workspace changes', () => {
  const state = workflow('Research the release quota');
  const search = { tool: 'glob', input: { pattern: '**/*Quota*' } };
  recordResult(state, { ...search, status: 'completed', result: {
    content: [{ type: 'text', text: 'No files found' }],
  } });
  assert.match(checkCall(state, search), /already failed/);
  assert.equal(checkCall(state, { ...search, input: { pattern: '**/*limits*' } }), undefined);
  recordResult(state, { tool: 'edit', status: 'completed', result: {} });
  assert.equal(checkCall(state, search), undefined);
});

test('reports check labels, exact observed URLs, inconsistent fields and the handoff', () => {
  const sources = new Set(['https://example.org/info']);
  const fact = 'Verified | Release | May | https://example.org/info';
  const report = fact + '\nUnresolved: none\nFailed checks: none';
  assert.deepEqual(reportIssues(report, sources), []);
  assert.match(reportIssues(report, new Set()).join(), /URL/);
  assert.match(reportIssues(report + '\n' + fact.replace('May', 'June'), sources).join(), /duplicate/);
  assert.match(reportIssues(fact, sources).join(), /Failed checks/);
  assert.match(reportIssues('Release in May', sources).join(), /Label/);
  const previous = new Map();
  assert.deepEqual(reportIssues(report, sources, previous), []);
  assert.match(reportIssues(report.replace('May', 'June'), sources, previous).join(), /correction/);
  const range = report.replace('https://example.org/info', 'policy.js:64-65 (tab limit)');
  assert.deepEqual(reportIssues(range, new Set(['policy.js:64', 'policy.js:65'])), []);
  assert.match(reportIssues(range, new Set(['policy.js:64'])).join(), /path:line/);
});

test('idle does not steer a failed tool response into a second handoff turn', async () => {
  const state = workflow('Check the app');
  state.failures.set('previous', 'execute failed');
  const replies = [];
  let text;
  const session = {
    context: async () => [{ type: 'assistant', content: [{ type: 'text', text }] }],
    synthetic: async event => replies.push(event.text),
  };
  for (text of [noAction, repairTimeout, repairUnavailable, 'No action ran. The model did not return a valid tool call.']) {
    await checkHandoff(session, 'session', state);
    assert.equal(replies.length, 0);
    assert.equal(JSON.parse(checkVerdict('{"verdict":"done"}', 'Check the app', [{ role: 'assistant', content: text }])).verdict, 'continue');
  }
  text = 'Everything is complete.';
  await checkHandoff(session, 'session', state);
  assert.equal(replies.length, 1);
});

test('numeric substring matches prompt one correction and cannot stand in for file citations', async () => {
  const state = workflow('Research the tab limit');
  recordResult(state, { tool: 'grep', input: { pattern: '12' }, status: 'completed',
    result: { content: [{ type: 'text', text: '  Line 12: if (commands.size > 128)' }] } });
  recordResult(state, { tool: 'read', input: { path: 'policy.js' }, status: 'completed',
    result: { content: [{ type: 'text', text: '64: if (tabs.length >= 3)' }] } });
  const replies = [];
  const session = {
    context: async () => [{ type: 'assistant', content: [{ type: 'text', text: '12 tabs' }] }],
    synthetic: async event => replies.push(event.text),
  };
  await checkHandoff(session, 'session', state);
  await checkHandoff(session, 'session', state);
  assert.equal(replies.length, 1);
  assert.match(replies[0], /substring matches for 12/);
  assert.deepEqual([...state.sources], ['policy.js:64']);
});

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
  assert.ok(context.system.some(part => /low risk/.test(part.text)));
  await before('rm old.txt');
  assert.equal(calls.at(-1), 'review');
  await assert.rejects(before('git reset --hard HEAD'), /destructive/);
});

test('the classifier can request native approval', async t => {
  const { before, calls } = await setup(t, 'ASK');
  await before('git push');
  assert.equal(calls.at(-1), 'review');
});

test('external publishing requires approval even when the classifier allows it', async t => {
  const { before, hooks } = await setup(t, 'ALLOW');
  await before('git push origin main');
  assert.match(hooks.review.resources[0], /External publishing requires approval/);
});

test('timeouts explain the review instead of implying that the model flagged a risk', async t => {
  const { before, hooks } = await setup(t, 'ALLOW');
  t.mock.method(globalThis, 'fetch', async () => { throw new DOMException('timeout', 'TimeoutError'); });
  await before('npm test');
  assert.match(hooks.review.resources[0], /Classifier timed out twice/);
});

test('an unanswered review retries once and still respects an explicit approval request', async t => {
  const { before, hooks } = await setup(t, 'ASK scope');
  const review = globalThis.fetch;
  let count = 0;
  t.mock.method(globalThis, 'fetch', async (...args) => {
    if (!count++) throw new DOMException('timeout', 'TimeoutError');
    return review(...args);
  });
  await before('npm test');
  assert.equal(count, 2);
  assert.match(hooks.review.resources[0], /scope is unclear/);
});

test('a safe inspection leaves native permission evaluation intact without a second inference', async t => {
  const { before, calls, hooks } = await setup(t, 'ALLOW');
  await before('git branch --show-current');
  assert.deepEqual(calls, []);
  const request = { action: 'shell', effect: 'ask', sessionID: 'session', source: { type: 'tool', id: 'call' } };
  hooks.evaluate(request);
  assert.equal(request.effect, 'ask');
});

test('a stopped Windows action cannot migrate to a browser, but inspection and explicit resumption work', async t => {
  const { hooks, context, before } = await setup(t, 'ALLOW');
  const control = { sessionID: 'session', id: 'desktop', tool: 'windows-mcp_VirtualMouse', input: {} };
  await hooks['execute.before'](control);
  hooks['execute.after']({ ...control, status: 'error', result: { structuredContent: { reason: 'user_stopped_control' } } });
  await hooks.context(context);
  const browser = { sessionID: 'session', id: 'web', tool: 'execute', input: { code: 'return tools.browser.tabs.list({})' } };
  await hooks['execute.before'](browser);
  assert.equal(browser.tool, 'classifier_skipped');
  assert.equal((await before('pwd')).tool, 'shell');
  hooks.prompt({ sessionID: 'session', prompt: { text: 'Resume Windows MCP' } });
  await hooks.context(context);
  const next = { ...control, id: 'again' };
  await hooks['execute.before'](next);
  assert.equal(next.tool, control.tool);
});

test('approval steers the next step and discards the original batch', async t => {
  const { hooks, before, calls } = await setup(t, 'CORRECT Run tests locally', {
    status: 'answered', answer: { plan: 'Run only unit tests' },
  });
  const original = before('git push');
  const sibling = before('npm publish');
  assert.equal(hooks.skipped.options.codemode, true);
  for (const call of [await original, await sibling, await before('npm publish')]) {
    assert.equal(call.tool, hooks.skipped.name);
    assert.match((await hooks.skipped.execute(call.input)).content[0].text, /Skipped/);
  }
  const [visible, correction] = calls.filter(call => typeof call === 'string');
  assert.match(visible, /Run tests locally/);
  assert.equal(correction, 'Run only unit tests');
});

test('a routine mismatch skips the call without requesting a plan or granting approval', async t => {
  const { before, calls } = await setup(t, 'CORRECT Check the status first');
  assert.equal((await before('Start-Sleep 1')).tool, 'classifier_skipped');
  assert.equal(calls.length, 1);
});

test('yes accepts only the proposal visible in the question', async t => {
  const { before, calls } = await setup(t, 'CORRECT Run tests locally', { status: 'answered', answer: { plan: 'yes' } });
  assert.equal((await before('git push')).tool, 'classifier_skipped');
  assert.match(calls.at(-2), /Run tests locally/);
  assert.equal(calls.at(-1), 'Run tests locally');
});

test('a status question preserves the original classifier goal', async t => {
  const { hooks, before, calls, context } = await setup(t, 'ALLOW');
  hooks.prompt({ sessionID: 'session', prompt: { text: 'what are you doing right now?' } });
  hooks.context(context);
  await before('npm test');
  assert.equal(calls[0].goal, 'Test locally');
  assert.ok(context.system.some(part => part.text.includes('Answer the status question')));
});

test('punctuation in a correction form does not approve or repeat the call', async t => {
  const { hooks, before, calls, context } = await setup(t, 'CORRECT Run tests locally', {
    status: 'answered', answer: { plan: '?' },
  });
  const call = await before('npm publish');
  assert.equal(call.tool, hooks.skipped.name);
  assert.match(call.input.id, /No correction was approved/);
  assert.ok(!calls.includes('?'));
  hooks.context(context);
  assert.deepEqual(context.tools, {});
});

test('stopping desktop control blocks retries through the browser and allows independent work', async t => {
  const { hooks, context, before } = await setup(t, 'ALLOW');
  const call = { sessionID: 'session', id: 'win', tool: 'windows-mcp_ListWindows', input: {} };
  await hooks['execute.before'](call);
  hooks['execute.after']({ ...call, status: 'error', error: { message: 'user_stopped_control' } });
  hooks.context(context);
  const retry = { ...call, id: 'retry', tool: 'browse_tabs' };
  await hooks['execute.before'](retry);
  assert.equal(retry.tool, 'classifier_skipped');
  for (let i = 0; i < 3; i++) {
    const blocked = { ...call, id: 'blocked' + i };
    await hooks['execute.before'](blocked);
    assert.equal(blocked.tool, 'classifier_skipped');
  }
  context.tools = { shell: {} };
  await hooks.context(context);
  assert.ok(context.tools.shell);
  assert.equal((await before('pwd')).tool, 'shell');
});

test('cancelling a correction stops the session', async t => {
  const { before, calls } = await setup(t, 'CORRECT Run tests locally', { status: 'cancelled' });
  await assert.rejects(before('git push'), /cancelled/);
  assert.equal(calls.at(-1), 'stop');
});

test('skipped or failed sign-in is not completion evidence', () => {
  const done = '{"verdict":"done","reason":"Signed in"}';
  const verdict = content => JSON.parse(checkVerdict(done, 'Sign in to app', [{ role: 'tool', content }])).verdict;
  assert.equal(verdict('Skipped. Display mask ignored.'), 'blocked');
  assert.equal(verdict('Session app unavailable'), 'blocked');
  assert.equal(verdict('Session app verified'), 'done');
  assert.equal(JSON.parse(checkVerdict(done, 'Sign in to app', [
    { role: 'assistant', tool_calls: [{ id: 'probe', function: { name: 'browse_status' } }] },
    { role: 'tool', tool_call_id: 'probe', content: '{"connected":true}' },
  ])).verdict, 'continue');
});

test('authorized sessions use a private client and keep failures local to the binding', async t => {
  const token = crypto.randomUUID();
  const requests = [];
  const app = createServer((req, res) => {
    requests.push(req.url);
    const ok = req.headers.authorization === 'Bearer ' + token;
    res.writeHead(req.url === '/down' ? 503 : ok ? 200 : 401);
    res.end(token);
  });
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
  t.after(() => app.close());
  const endpoint = 'http://127.0.0.1:' + app.address().port;
  const client = `
    const [base, name] = process.argv.slice(1);
    const secret = process.env.DISPOSABLE_SESSION;
    if (name === 'missing') process.exit(10);
    const probe = value => fetch(base + '/' + name, { headers: { authorization: 'Bearer ' + value } });
    let response = await probe(name === 'expired' || name === 'refresh' ? 'stale' : secret);
    if (response.status === 401 && name === 'refresh') response = await probe(secret);
    console.error(await response.text());
    console.log(secret);
    process.exitCode = response.ok ? 0 : response.status === 401 ? 11 : 1;
  `;
  const cases = { active: 'verified', missing: 'missing', expired: 'expired', refresh: 'verified', down: 'unavailable' };
  const saved = process.env.OPENCODE_SESSION_CLIENTS;
  const priorToken = process.env.DISPOSABLE_SESSION;
  t.after(() => {
    if (priorToken === undefined) delete process.env.DISPOSABLE_SESSION;
    else process.env.DISPOSABLE_SESSION = priorToken;
    if (saved === undefined) delete process.env.OPENCODE_SESSION_CLIENTS;
    else process.env.OPENCODE_SESSION_CLIENTS = saved;
  });
  process.env.DISPOSABLE_SESSION = token;
  process.env.OPENCODE_SESSION_CLIENTS = JSON.stringify(Object.fromEntries(Object.keys(cases).map(name =>
    [name, [process.execPath, '--input-type=module', '-e', client, endpoint, name]])));
  const { hooks, context, before, calls } = await setup(t, 'ALLOW');
  await assert.rejects(hooks.client.execute({ binding: 'other' }), /Unknown session/);
  for (const [binding, expected] of Object.entries(cases)) {
    const event = { sessionID: 'session', tool: 'authorized_session', input: { binding }, id: binding };
    await hooks['execute.before'](event);
    assert.equal(event.tool, 'authorized_session');
    const result = await hooks.client.execute(event.input);
    assert.equal(result.content[0].text, 'Session ' + binding + ' ' + expected);
    assert.equal(result.isError, expected !== 'verified');
    await hooks['execute.after']({ ...event, status: result.isError ? 'failed' : 'completed', result });
    await hooks.context(context);
    await hooks['execute.before'](event);
    assert.equal(event.tool, 'classifier_skipped');
    assert.ok(!JSON.stringify({ result, calls, context }).includes(token));
  }
  assert.deepEqual(requests, ['/active', '/expired', '/refresh', '/refresh', '/down']);
  for (let i = 0; i < 5; i++) {
    assert.equal((await before('custom login --password [MASKED]')).tool, 'classifier_skipped');
    context.tools = { shell: {} };
    await hooks.context(context);
    assert.ok(context.tools.shell);
  }
  assert.equal((await before('pwd')).tool, 'shell');
});

test('invalid browser steps cannot interrupt parallel tool filtering', () => {
  const shell = { function: { name: 'shell', arguments: '{"command":"pwd"}' } };
  for (const steps of ['[MASKED]', [null, { action: 'fill', value: '[MASKED]' }]]) {
    const invalid = { function: { name: 'local_browser', arguments: JSON.stringify({ steps }) } };
    assert.deepEqual(prepareCalls([invalid, shell]), [shell]);
  }
});

test('filter unsafe commands before display and preserve parallel calls across chunks', async t => {
  const { hooks } = await setup(t, 'ALLOW');
  const unsafe = JSON.stringify({ command: 'curl.exe -X POST -d ' +
    JSON.stringify({ token: '[REDACTED]', password: 'disposable-test-value' }) });
  const safe = JSON.stringify({ command: 'echo hello | grep -i "hello\\|world"' });
  const split = unsafe.indexOf('DACTED');
  const first = { index: 0, id: 'a', type: 'function', function: { name: 'shell', arguments: unsafe.slice(0, split) } };
  const other = { index: 1, id: 'b', type: 'function', function: { name: 'shell', arguments: safe } };
  const chunks = [[first, { ...other, function: { name: 'shell', arguments: safe.slice(0, 5) } }], [
    { index: 0, function: { arguments: unsafe.slice(split) } },
    { index: 1, id: null, type: null, function: { name: null, arguments: safe.slice(5) } },
  ], []];
  const stream = chunks.map(parts => 'data: ' + JSON.stringify({ choices: [{
    delta: { tool_calls: parts }, finish_reason: parts.length ? null : 'tool_calls',
  }] }) + '\n\n').join('') + 'data: [DONE]\n\n';
  const filtered = await filterStream(new Response(stream), () => {}).text();
  assert.doesNotMatch(filtered, /REDACTED|disposable-test-value|curl.exe|grep -i/);
  const calls = filtered.split('\n').filter(line => line.startsWith('data: {'))
    .flatMap(line => JSON.parse(line.slice(6)).choices[0].delta.tool_calls ?? []);
  assert.deepEqual(calls.map(call => [call.id, call.function.name]), [['b', 'shell']]);
  assert.equal(calls[0].index, 0);
  assert.equal(JSON.parse(calls[0].function.arguments).command, "echo hello | Select-String -Pattern 'hello|world'");
  const request = new Request('http://localhost');
  first.function.arguments = unsafe.replace('[REDACTED]', 'another-disposable-value');
  const event = { request, response: Response.json({ choices: [{ message: { tool_calls: [first] } }] }) };
  await hooks['http.response'](event);
  assert.doesNotMatch(await event.response.text(), /disposable|curl.exe/);
});

test('isolated sign-in hands off once to the advertised profile without replaying a rejected command', async t => {
  const { hooks, context, calls, before } = await setup(t, 'ALLOW');
  const sessionID = context.sessionID;
  hooks.prompt({ sessionID, prompt: { text: 'Check the local app in the browser' } });
  context.tools = { local_browser: {}, browse_status: {}, shell: {} };
  await hooks.context(context);
  const inspect = { sessionID, id: 'page', tool: 'local_browser', input: { url: 'http://127.0.0.1:9000/', steps: [] } };
  await hooks['execute.before'](inspect);
  const text = JSON.stringify({ controls: [['INPUT', 'Password'], ['BUTTON', 'Sign in']] });
  await hooks['execute.after']({ ...inspect, status: 'completed', result: { content: [{ type: 'text', text }] } });
  await hooks.context(context);
  assert.equal(context.tools.local_browser, undefined);
  assert.ok(context.system.some(s => s.text.includes('Use Browse extension')));
  const request = new Request('http://localhost', { method: 'POST',
    body: JSON.stringify({ tools: [{ type: 'function', function: { name: 'browse_status' } }] }) });
  const reject = async () => {
    const call = { id: 'unsafe', type: 'function', function: { name: 'shell',
      arguments: JSON.stringify({ command: 'curl.exe -H "Authorization: Bearer [MASKED]" http://localhost' }) } };
    const event = { sessionID, request, response: Response.json({ choices: [
      { finish_reason: 'tool_calls', message: { tool_calls: [call] } },
    ] }) };
    await hooks['http.response'](event);
    const data = await event.response.json();
    assert.doesNotMatch(JSON.stringify(data), /classifier_skipped|MASKED|curl.exe/);
    return data.choices[0];
  };
  assert.deepEqual((await reject()).message.tool_calls[0].function, { name: 'browse_status', arguments: '{}' });
  await hooks.context(context);
  assert.equal((await reject()).finish_reason, 'stop');
  const delta = { content: '<tool_call>invalid' };
  const event = { sessionID, request, response: new Response('data: ' +
    JSON.stringify({ choices: [{ delta, finish_reason: 'stop' }] }) + '\n\n',
    { headers: { 'content-type': 'text/event-stream' } }) };
  await hooks['http.response'](event);
  assert.doesNotMatch(await event.response.text(), /retry also failed/);
  await hooks['experimental.idle']({ sessionID, background: [] });
  assert.deepEqual(calls, []);
  const independent = await before('pwd');
  assert.equal(independent.tool, 'shell');
  await hooks['execute.after']({ ...independent, status: 'completed', result: { content: [] } });
  await hooks.context(context);
  event.response = new Response('data: ' +
    JSON.stringify({ choices: [{ delta, finish_reason: 'stop' }] }) + '\n\n',
    { headers: { 'content-type': 'text/event-stream' } });
  await hooks['http.response'](event);
  assert.doesNotMatch(await event.response.text(), /Unexecuted tool call|retry also failed/);
  await hooks['experimental.idle']({ sessionID, background: [] });
  assert.deepEqual(calls, []);
  assert.equal((await reject()).finish_reason, 'stop');
});

test('a rejected credential request never injects an idle message or starts a replay', async t => {
  const { hooks, context, calls } = await setup(t, 'ALLOW');
  const sessionID = context.sessionID;
  const call = { index: 0, function: { name: 'shell', arguments: '{"command":"app login [REDACTED]"}' } };
  for (let i = 0; i < 2; i++) {
    const frame = { choices: [{ delta: { tool_calls: [call] }, finish_reason: 'tool_calls' }] };
    const event = { sessionID, request: new Request('http://localhost'),
      response: new Response('data: ' + JSON.stringify(frame) + '\n\n', { headers: { 'content-type': 'text/event-stream' } }) };
    await hooks['http.response'](event);
    const output = await event.response.text();
    assert.doesNotMatch(output, /classifier_skipped|REDACTED|browse_status|The proposed credential request/);
    assert.match(output, /"finish_reason":"stop"/);
    await hooks['experimental.idle']({ sessionID, background: [] });
    await hooks.context(context);
  }
  assert.deepEqual(calls, []);
});

test('remove only standalone repair noise from model context, preserving original history', async t => {
  const { hooks, context } = await setup(t, 'ALLOW');
  const error = 'Unexecuted tool call. The model returned text instead of a structured action.';
  const failed = error + ' The retry also failed. No command was executed from this text.';
  const steer = 'Tool syntax appeared in ordinary text. Inspect the previous tool results. If there is no matching execution or pending job, use the proper structured tool once. Never repeat a completed action.';
  const message = (role, text) => ({ role, content: [{ type: 'text', text }] });
  const original = [message('user', 'Check the app'), message('assistant', error), message('user', steer),
    message('assistant', failed), message('assistant', 'I inspected the logs. ' + error), message('user', error),
    { role: 'assistant', content: [{ type: 'tool-call', id: 'real' }] }, message('tool', error)];
  original[3].content.unshift({ type: 'reasoning', text: 'intermediate reasoning' });
  context.messages = original;
  await hooks.context(context);
  assert.deepEqual(context.messages, [original[0], ...original.slice(4)]);
  assert.equal(original.length, 8);
  const messages = [{ role: 'assistant', content: failed }];
  assert.equal(checkVerdict('{"verdict":"continue"}', 'Check the app', messages), '{"verdict":"continue"}');
  assert.equal(JSON.parse(checkVerdict('{"verdict":"done","reason":"all done"}', 'Check the app', messages)).verdict, 'continue');
});

test('incomplete tool arguments never reach execution or suppress a valid sibling', () => {
  const valid = { function: { name: 'shell', arguments: '{"command":"pwd"}' } };
  for (const args of ['{"command":', 'null', '[]', '"plain text"', undefined]) {
    const invalid = { function: { name: 'shell', arguments: args } };
    let reason;
    assert.deepEqual(prepareCalls([invalid, valid], (_, why) => { reason = why; }), [valid]);
    assert.equal(reason, 'format');
  }
});

test('malformed output gets one constrained regeneration before the idle hook', async t => {
  const { hooks, calls } = await setup(t, 'ALLOW');
  const url = 'http://127.0.0.1:11434/v1/chat/completions';
  const tool = { type: 'function', function: { name: 'shell', parameters: { type: 'object' } } };
  let response;
  const retries = [];
  fetch.mock.mockImplementation(async (target, options) => {
    retries.push([target, JSON.parse(options.body)]);
    return Response.json({ choices: [{ finish_reason: 'tool_calls', message: { tool_calls: [response] } }] });
  });
  const send = async (name, input) => {
    response = { type: 'function', id: 'retry', function: { name, arguments: JSON.stringify(input) } };
    const request = new Request(url, { method: 'POST', body: JSON.stringify({
      model: 'active-model', messages: [{ role: 'user', content: 'Check directory' }], tools: [tool], stream: true,
    }) });
    const raw = ['<tool_', 'call>do not replay</tool_call>', ''].map(content => 'data: ' +
      JSON.stringify({ choices: [{ delta: { content }, finish_reason: content ? null : 'stop' }] }) + '\n\n').join('');
    const event = { request, sessionID: 'session', response: new Response(raw, { headers: { 'content-type': 'text/event-stream' } }) };
    await hooks['http.response'](event);
    const text = await event.response.text();
    assert.doesNotMatch(text, /do not replay|MASKED/);
    await hooks['experimental.idle']({ sessionID: 'session', background: [] });
    return text.split('\n').filter(l => l.startsWith('data: ')).map(l => JSON.parse(l.slice(6)).choices[0]);
  };
  const result = await send('shell', { command: 'pwd' });
  assert.equal(retries[0][0], url);
  assert.equal(retries[0][1].tool_choice, 'required');
  assert.equal(retries[0][1].parallel_tool_calls, false);
  assert.deepEqual(retries[0][1].tools[0], tool);
  assert.doesNotMatch(JSON.stringify(retries), /do not replay/);
  assert.deepEqual(result.flatMap(c => c.delta.tool_calls ?? []), [{ ...response, index: 0 }]);
  assert.equal(result.at(-1).finish_reason, 'tool_calls');
  await send('shell', { command: 'pwd' });
  assert.equal(retries.length, 1);
  const notice = { role: 'assistant', content: [{ type: 'text', text: 'No action ran. The model did not return a valid tool call.' }] };
  const context = { sessionID: 'session', model: { id: 'active-model' }, messages: [notice], system: [] };
  await hooks.context(context);
  assert.deepEqual(context.messages, []);
  assert.ok(context.system.some(part => part.text.includes('structured tool calling')));
  await send('not_offered', {});
  assert.equal(retries.length, 2);
  context.messages = [notice, notice];
  await hooks.context(context);
  await send('shell', { command: 'pwd' });
  assert.equal(retries.length, 2);
  assert.deepEqual(calls, []);
  for (const [name, args] of [['respond_without_action', { text: 'Already checked.' }],
    ['not_offered', {}], ['shell', { command: 'app login [MASKED]' }]]) {
    hooks.prompt({ sessionID: 'session', prompt: { text: 'Check directory' } });
    await hooks.context({ sessionID: 'session', model: { id: 'active-model' }, messages: [], system: [] });
    const answer = await send(name, args);
    assert.equal(answer.at(-1).finish_reason, 'stop');
    assert.ok(answer.every(c => !c.delta.tool_calls));
    if (name === 'respond_without_action') assert.equal(answer.at(-1).delta.content, args.text);
  }
  for (const [cause, expected] of [['TimeoutError', repairTimeout], ['TypeError', repairUnavailable]]) {
    hooks.prompt({ sessionID: 'session', prompt: { text: 'Check directory' } });
    await hooks.context({ sessionID: 'session', model: { id: 'active-model' }, messages: [], system: [] });
    fetch.mock.mockImplementation(async () => { throw new DOMException('private fixture', cause); });
    const answer = await send('shell', { command: 'pwd' });
    assert.equal(answer.at(-1).delta.content, expected);
    assert.doesNotMatch(JSON.stringify(answer), /private fixture/);
  }
});

test('timer scripts are replaced before opening tabs, with no execution of the original', async t => {
  const { hooks, calls } = await setup(t, 'ALLOW');
  const url = 'http://127.0.0.1:11434/v1/chat/completions';
  const script = 'await tools.browser.tabs.open({url:"http://localhost:9876"}); await new Promise(resolve => setTimeout(resolve, 500));';
  const proposal = code => ({ type: 'function', id: 'test', function: { name: 'execute', arguments: JSON.stringify({ code }) } });
  const replacement = proposal('return await tools.browser.tabs.list({});');
  const requests = [];
  fetch.mock.mockImplementation(async (_, options) => {
    requests.push(options.body);
    return Response.json({ choices: [{ finish_reason: 'tool_calls', message: { tool_calls: [replacement] } }] });
  });
  const request = new Request(url, { method: 'POST', body: JSON.stringify({
    model: 'active-model', messages: [{ role: 'user', content: 'Check local page' }],
    tools: [{ type: 'function', function: { name: 'execute' } }],
  }) });
  const event = { sessionID: 'session', request, response: Response.json({ choices: [
    { message: { tool_calls: [proposal(script)] }, finish_reason: 'tool_calls' },
  ] }) };
  await hooks['http.response'](event);
  const data = await event.response.json();
  assert.equal(requests.length, 1);
  assert.match(requests[0], /Code Mode has no timers/);
  assert.doesNotMatch(requests[0], /9876/);
  assert.deepEqual(data.choices[0].message.tool_calls, [{ ...replacement, index: 0 }]);
  const safe = proposal('return "setTimeout(test,100)"; // setTimeout()');
  assert.deepEqual(prepareCalls([proposal(script), safe]), [safe]);
  await hooks['experimental.idle']({ sessionID: 'session', background: [] });
  assert.deepEqual(calls, []);
});

test('reject selector-based actions before navigation, preserving waits and literal examples', () => {
  const call = code => ({ function: { name: 'execute', arguments: JSON.stringify({ code }) } });
  const safe = [
    call('await tools.browser.wait({tabID, selector: "#search"});'),
    call('await tools.browser.fill({tabID, ref, text: "selector: example"});'),
    call('return "tools.browser.click({selector: x})"; // tools.browser.fill({selector: x})'),
  ];
  for (const action of ['fill({tabID: tab.id, selector: "#search", value: "sample"})', 'click({"selector": "#go", tabID})']) {
    const invalid = call('await tools.browser.navigate({tabID, url}); await tools.browser.' + action);
    let reason;
    assert.deepEqual(prepareCalls([invalid, ...safe], (_, issue) => { reason = issue; }), safe);
    assert.equal(reason, 'browser-ref');
  }
});

test('a missing built-in inventory recovers in the same chat without changing profiles', async t => {
  const { hooks, context } = await setup(t, 'ALLOW');
  const sessionID = context.sessionID;
  hooks.prompt({ sessionID, prompt: { text: 'Use the built-in browser' } });
  await hooks.context(context);
  const probe = id => ({ sessionID, id, tool: 'execute', input: { code: 'return await tools.browser.tabs.list({});' } });
  const first = probe('first');
  await hooks['execute.before'](first);
  await hooks['execute.after']({ ...first, status: 'completed', result: { metadata: { error: true, toolCalls: [] },
    content: [{ type: 'text', text: "Error: Unknown tool 'browser.tabs.list'." }] } });
  await hooks.context(context);
  const again = probe('again');
  await hooks['execute.before'](again);
  assert.equal(again.tool, 'execute');
  await hooks['execute.after']({ ...again, status: 'completed', result: { content: [{ type: 'text', text: '{"tabs":[]}' }] } });
  const read = { sessionID, id: 'read', tool: 'browser_snapshot', input: { tabID: 'tab1' } };
  await hooks['execute.before'](read);
  await hooks['execute.after']({ ...read, status: 'completed', result: {
    content: [{ type: 'text', text: 'cancelled?: boolean, permission denied, user_stopped_control' }] } });
  await hooks.context(context);
  const next = probe('next');
  await hooks['execute.before'](next);
  assert.equal(next.tool, 'execute');
});
