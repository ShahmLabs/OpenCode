/**
 * Check recovery behavior against the acceptance fixtures.
 *
 * Name: recovery.test.mjs
 * Component: OpenCode Acceptance
 * Maintainer: HomeLab
 * Execution: Acceptance test
 * Trigger: OpenCode verification suite
 * Dependencies: Node.js and the OpenCode workspace
 * Permissions: Local evaluator account
 * Inputs: recovery fixtures and the implementation under test
 * Outputs: recovery assertions and test result
 * Logging: Test runner output and errors
 * ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
 * SideEffects: Runs the test cases and any fixture setup and teardown.
 * Recovery: Reset the affected fixture and repeat the failing case.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkCall, checkHandoff, recordResult, workflow } from '../../plugins/autoclassifier/workflow.js';
import { pageContext, outcome, start, recoveryContext, restore, reconcile, checkpoint } from '../../plugins/autoclassifier/recovery.js';

test('resuming a web task removes legacy desktop fallback and preserves explicit choices', () => {
  const saved = { goal: 'Read a website', browser: { order: ['opera', 'desktop'] } };
  assert.deepEqual(restore(null, saved).browser.order, ['opera']);
  saved.browser.order = [];
  assert.deepEqual(restore(null, saved).browser.order, []);
  saved.browser.order = ['desktop'];
  saved.goal = 'Use Windows MCP';
  assert.deepEqual(restore(null, saved).browser.order, ['desktop']);
});

const shell = command => ({ tool: 'shell', input: { command }, status: 'completed', result: {
  metadata: { exit: 0 }, content: [{ type: 'text', text: '{"error":"invalid configuration"}' }],
} });

test('empty discovery is not a passing test even when the wrapper exits zero', () => {
  const state = workflow('Repair an app');
  const run = shell('python -m unittest');
  run.result.content[0].text = 'Ran 0 tests in 0.00s';
  recordResult(state, run);
  assert.equal(state.recovery.discovery, true);
  assert.equal(state.recovery.verification, undefined);
  run.result.content[0].text = 'Ran 3 tests in 0.01s\nOK';
  recordResult(state, run);
  assert.equal(state.recovery.discovery, undefined);
  assert.equal(state.recovery.verification.check, 'unittest');
});

test('an edit invalidates earlier verification even if it repeats an old change', () => {
  const state = workflow('Fix a broken feature');
  const context = () => { const parts = []; recoveryContext(state, parts); return parts.map(p => p.text).join(' '); };
  assert.match(context(), /Reproduce the reported action/);
  const edit = { tool: 'edit', input: { path: 'app.py' }, status: 'completed', result: {} };
  recordResult(state, edit);
  recordResult(state, { ...shell('npm test'), result: { metadata: { exit: 0 } } });
  assert.equal(state.recovery.verification.exit, 0);
  recordResult(state, edit);
  assert.equal(state.recovery.verification, undefined);
  assert.match(context(), /Changes are unverified/);
});

test('different commands for one dependency remain independent across resumption', () => {
  const state = workflow('Check a local dependency');
  for (const cmd of ['python -c "import bcrypt"', 'php -r "password_hash(...)"']) {
    const event = shell(cmd);
    assert.equal(checkCall(state, event), undefined);
    assert.equal(outcome(event), 'failed');
    recordResult(state, event);
  }
  const resumed = restore(null, { goal: state.goal, recovery: JSON.parse(JSON.stringify(state.recovery)),
    failures: [...state.failures] }, 'continue');
  for (const cmd of ["node -e \"require('bcrypt')\"", 'bcrypt', 'npm install bcrypt']) {
    assert.equal(checkCall(resumed, shell(cmd), assert.fail), undefined);
  }
  assert.equal(checkCall(resumed, shell('git status')), undefined);
});

test('pending and interrupted work cannot be resubmitted or mistaken for success', () => {
  const state = workflow('Build locally');
  const call = shell('npm run build');
  start(state, call);
  assert.match(checkCall(state, call), /pending/);
  recordResult(state, { ...call, status: 'error', error: { message: 'interrupted' } });
  assert.equal(state.recovery.last.status, 'interrupted');
  Object.values(state.recovery.pending)[0].since -= 91000;
  const messages = [];
  recoveryContext(state, messages);
  assert.match(messages[0].text, /unverified/);
  assert.match(checkCall(state, shell('rtk npm run build')), /unverified/);
  assert.equal(outcome({ ...call, result: { content: [{ type: 'text', text: 'Skipped. No action.' }] } }), 'skipped');
});

test('unchanged results prompt reassessment without blocking subsequent reads', () => {
  const state = workflow('Inspect the repository');
  const read = { tool: 'read', input: { path: 'README.md' }, status: 'completed' };
  for (let i = 0; i < 5; i++) recordResult(state, read);
  const hints = [];
  recoveryContext(state, hints, []);
  assert.match(hints[0].text, /previous result/);
  assert.equal(checkCall(state, read), undefined);
  assert.equal(checkCall(state, { ...read, input: { path: 'package.json' } }), undefined);
});

test('a new turn can retry a failed read once, and success retires the saved failure', () => {
  const state = workflow('Inspect a fixture');
  const read = { tool: 'read', input: { path: 'sample' } };
  const failure = { ...read, status: 'error', error: { message: 'temporary error' } };
  recordResult(state, failure);
  assert.match(checkCall(state, read), /already failed/);
  const retry = workflow('try again', state);
  assert.equal(checkCall(retry, read), undefined);
  recordResult(retry, failure);
  assert.match(checkCall(retry, read), /already failed/);
  const next = workflow('continue', retry);
  assert.equal(checkCall(next, read), undefined);
  recordResult(next, { ...read, status: 'completed', result: {} });
  assert.equal(next.failures.size, 0);
  assert.equal(next.recovery.blocker, undefined);
  assert.equal(next.recovery.hypothesis, undefined);
  assert.deepEqual(next.recovery.attempts, {});
  assert.equal(checkCall(next, read), undefined);
});

test('a success does not clear a different failure or permit replaying a partial write', () => {
  const state = workflow('Change a setting');
  const code = { tool: 'execute', input: { code: 'await tools.browser.click({tabID, ref})' } };
  recordResult(state, { ...code, status: 'error' });
  recordResult(state, { tool: 'read', input: { path: 'notes' }, status: 'completed', result: {} });
  assert.equal(state.failures.size, 1);
  assert.match(checkCall(workflow('retry', state), code), /already failed/);
  const read = { tool: 'execute', input: { code: 'return (await tools.browser.snapshot({tabID:"one"})).content' } };
  recordResult(state, { ...read, status: 'error' });
  assert.equal(checkCall(workflow('try again', state), read), undefined);
  const denied = { tool: 'read', input: { path: 'denied' } };
  recordResult(state, { ...denied, status: 'denied' });
  assert.ok(checkCall(workflow('retry', state), denied));
});

test('a repeated successful verification counts even when its output matches an earlier run', () => {
  const state = workflow('Fix the build');
  const testRun = { ...shell('npm test'), result: { metadata: { exit: 0 } } };
  recordResult(state, testRun);
  recordResult(state, { tool: 'edit', input: { path: 'app.js' }, status: 'completed', result: {} });
  assert.equal(state.recovery.verification, undefined);
  recordResult(state, testRun);
  assert.equal(state.recovery.verification.exit, 0);
});

test('a matching job result reconciles pending work and a correction retains the objective', () => {
  const state = workflow('Build locally');
  const build = shell('npm run build');
  recordResult(state, { ...build, result: { output: { shellID: 'job1' } } });
  const next = workflow('also check the output', state);
  assert.match(next.goal, /Build locally/);
  assert.match(checkCall(next, build), /pending/);
  recordResult(next, { tool: 'shell_output', input: { shellID: 'job1' }, status: 'completed', result: { output: { exit: 0 } } });
  assert.deepEqual(next.recovery.pending, {});
});

test('denied operations stay denied under another tool and exit zero can still fail', () => {
  const state = workflow('Run a check');
  recordResult(state, { ...shell('curl https://example.org/check'), status: 'denied' });
  assert.match(checkCall(state, { tool: 'execute', input: { code: 'fetch("https://example.org/check")' } }), /denied/);
  assert.equal(outcome({ ...shell('test'), result: { structuredContent: { success: false }, metadata: { exit: 0 } } }), 'failed');
});

test('rewritten Code Mode scripts returning null from tab inventory warn without blocking', () => {
  const state = workflow('Check browser tabs');
  const inventory = name => ({ tool: 'execute', input: { code: 'const ' + name + ' = await tools.browser.tabs.list(); return ' + name + '.length' },
    status: 'completed', result: { metadata: { toolCalls: [{ tool: 'browser.tabs.list', status: 'completed' }] },
      content: [{ type: 'text', text: 'null' }] } });
  for (const name of ['a', 'b']) recordResult(state, inventory(name));
  const warnings = [];
  assert.equal(checkCall(state, inventory('c'), text => warnings.push(text)), undefined);
  assert.match(warnings[0], /failed twice/);
});

test('a delayed acknowledgment is reconciled once from the matching session call', async () => {
  const state = workflow('Run tests');
  const event = { ...shell('npm test'), id: 'check' };
  start(state, event);
  let reads = 0;
  const read = async () => {
    reads++;
    return [{ content: [{ type: 'tool', id: 'check', state: { status: 'completed', metadata: { exit: 0 } } }] }];
  };
  await reconcile(state, read);
  assert.equal(reads, 0);
  await reconcile(state, read, Date.now() + 91000);
  assert.equal(reads, 1);
  assert.deepEqual(state.recovery.pending, {});
  assert.equal(state.recovery.last.status, 'completed');
});

test('reassessment permits one new recovery and preserves unrelated work', () => {
  const state = workflow('Check a service');
  for (let i = 0; i < 4; i++) recordResult(state, shell('check ' + i));
  assert.equal(checkCall(state, shell('verify')), undefined);
  assert.equal(checkCall(state, shell('check 3')), undefined);
  recordResult(state, { tool: 'read', input: { path: 'config.json' }, status: 'completed' });
  assert.equal(checkCall(state, shell('verify')), undefined);
  recordResult(state, shell('verify'));
  assert.equal(checkCall(state, shell('rtk verify')), undefined);
  recordResult(state, shell('rtk verify'));
  assert.equal(checkCall(state, shell('verify --quiet'), assert.fail), undefined);
  assert.equal(checkCall(state, shell('git status')), undefined);
});

test('the disk checkpoint rebuilds task context without the old conversation', t => {
  const root = mkdtempSync(join(tmpdir(), 'workflow-'));
  const old = process.env.LOCALAPPDATA;
  process.env.LOCALAPPDATA = root;
  t.after(() => {
    process.env.LOCALAPPDATA = old;
    rmSync(root, { recursive: true, force: true });
  });
  const state = workflow('Repair tab selection\npassword=private', undefined, root);
  recordResult(state, { tool: 'todowrite', input: { todos: [{ content: 'Check inventory', status: 'pending' }] }, status: 'completed' });
  recordResult(state, { tool: 'edit', input: { path: 'browser.js' }, status: 'completed' });
  recordResult(state, { ...shell('npm test'), result: { metadata: { exit: 0 } } });
  recordResult(state, shell('check service'));
  start(state, shell('npm run build'));
  checkpoint('ses_abc', root).save(state);
  const resumed = restore(null, checkpoint('ses_abc', root).read(), 'continue');
  const system = [];
  recoveryContext(resumed, system);
  for (const token of ['Repair tab selection', 'Check inventory', 'browser.js', 'test', 'shell failed', 'shell pending'])
    assert.ok(system[0].text.includes(token), token);
  assert.doesNotMatch(system[0].text, /private/);
  assert.match(checkCall(resumed, shell('npm run build')), /pending/);
});

test('a Code Mode reference error is terminal even when it mentions setTimeout', async () => {
  const state = workflow('Check local page in browser');
  const code = 'await tools.browser.tabs.open({url:"http://localhost:9876"}); await new Promise(r => setTimeout(r, 500));';
  const event = { tool: 'execute', input: { code }, id: 'open' };
  const message = "ReferenceError: Unknown identifier 'setTimeout'.";
  start(state, event);
  const failed = { ...event, status: 'error', error: { message } };
  assert.equal(outcome(failed), 'failed');
  recordResult(state, { ...failed, input: { code: '// wrapped by browser hook\n' + code } });
  assert.deepEqual(state.recovery.pending, {});
  assert.equal(checkCall(state, { ...event, input: { code: 'return await tools.browser.tabs.list({});' } }), undefined);
  start(state, event);
  await reconcile(state, async () => [{ content: [{ type: 'tool', id: 'open', state: { status: 'error', error: message } }] }], Date.now() + 91000);
  assert.deepEqual(state.recovery.pending, {});
  for (const message of ['TimeoutError: navigation', 'Operation timed out', 'ETIMEDOUT'])
    assert.equal(outcome({ ...failed, error: { message } }), 'timed out');
});

test('a rejected scroll does not strand a job or end unfinished work after a successful read', async () => {
  const state = workflow('Enable the three MCP servers');
  const input = { tabID: 'one', amount: 300 };
  const script = { tool: 'execute', id: 'scroll', input: { code: 'await tools.browser.scroll({tabID,amount:300})' } };
  start(state, script);
  start(state, { tool: 'browser_scroll', id: 'nested', input });
  recordResult(state, { ...script, status: 'completed', result: {
    metadata: { error: true, toolCalls: [{ tool: 'browser.scroll', input, status: 'error' }] },
    content: [{ type: 'text', text: 'Error: Invalid arguments for tool "browser_scroll"' }],
  } });
  assert.deepEqual(state.recovery.pending, {});
  recordResult(state, { tool: 'browser_snapshot', input: { tabID: 'one' }, status: 'completed', result: {} });
  const replies = [];
  const idle = (s, text) => checkHandoff({
    context: async () => [{ type: 'assistant', content: [{ type: 'text', text }] }],
    synthetic: async event => replies.push(event),
  }, 'session', s, async () => undefined);
  const incomplete = 'The call failed. The servers still need to be added.';
  await idle({ ...state, controlStopped: true }, incomplete);
  await idle({ ...state, goal: 'Why did enable fail?' }, incomplete);
  await idle({ ...state }, 'Failed earlier, recovered. All three are enabled.');
  await idle({ ...state }, 'No changes made. Permission denied.');
  assert.equal(replies.length, 0);
  await idle(state, incomplete);
  await idle(state, incomplete);
  assert.equal(replies.length, 1);
  assert.equal(replies[0].resume, true);
});

test('invalid wait arguments are terminal even when the schema lists timeout', async () => {
  const state = workflow('Inspect the browser');
  const input = { tabID: 'invalid', timeout: 10000 };
  const wait = { id: 'nested', tool: 'browser_wait', input };
  const script = { id: 'script', tool: 'execute', input: { code: 'await tools.browser.wait({tabID:"invalid",timeout:10000})' } };
  const result = { metadata: { error: true, toolCalls: [{ tool: 'browser.wait', status: 'error', input }] },
    content: [{ type: 'text', text: 'Error: Invalid arguments for tool "browser_wait":\nExpected input: { timeout?: number }' }] };
  assert.equal(outcome({ ...script, status: 'completed', result }), 'failed');
  start(state, script);
  start(state, wait);
  await reconcile(state, async () => [{ content: [{ type: 'tool', id: script.id, state: { ...result, status: 'completed' } }] }], Date.now() + 91000);
  assert.deepEqual(state.recovery.pending, {});
  assert.match(checkCall(state, script), /already failed/);
});

test('JavaScript logical OR does not truncate an operation like a shell pipeline', () => {
  const state = workflow('Inspect a page');
  const script = code => ({ tool: 'execute', input: { code: 'const f = e => e.message || e; ' + code } });
  const pending = script('await tools.browser.click({tabID, ref})');
  start(state, pending);
  assert.match(checkCall(state, pending), /pending/);
  assert.equal(checkCall(state, script('return tools.browser.snapshot({tabID})')), undefined);
});

test('one failed inspection after reassessment cannot block a different filter', () => {
  const state = workflow('Read logs');
  recordResult(state, shell('check one'));
  recordResult(state, shell('check two'));
  recordResult(state, { tool: 'read', input: { path: 'config' }, status: 'completed' });
  recordResult(state, shell('docker logs demo | Select-Object -Last 5'));
  recordResult(state, shell('docker logs demo | Select-String example'));
  assert.equal(checkCall(state, shell('docker logs demo | Select-Object -Last 15')), undefined);
  start(state, shell('docker logs demo | Select-Object -Last 25'));
  assert.match(checkCall(state, shell('docker logs demo | Select-Object -Last 30')), /pending/);
});

test('new browser refs on the same page provide advice without blocking the next inspection', () => {
  const state = workflow('Inspect the browser');
  function inspectPage(ref, count = 3) {
    const text = '  @e' + ref + ' [button] Items ' + count;
    const event = { tool: 'execute', input: { code: 'return tools.browser.snapshot({tabID:"tab-1"}) // attempt ' + ref },
      status: 'completed', result: { metadata: { toolCalls: [{ tool: 'browser.snapshot', status: 'completed' }] },
        content: [{ type: 'text', text }] } };
    assert.ok(!checkCall(state, event));
    recordResult(state, event);
    const updates = [];
    recoveryContext(state, updates, []);
    assert.equal(event.result.content[0].text, text);
    return updates.some(p => p.text.includes('Same visible page'));
  }
  assert.equal(inspectPage(1), false);
  for (let i = 2; i <= 7; i++) {
    recordResult(state, { tool: 'execute', input: { code: 'return await tools.browser.tabs.list({});' },
      status: 'completed', result: { content: [{ type: 'text', text: '{"connected":true,"tabs":[]}' }] } });
    assert.equal(inspectPage(i), true);
  }
  assert.equal(inspectPage(8, 4), false);
});

test('a stale document permits a new snapshot of the same tab without replaying the click', () => {
  const state = workflow('Inspect a local browser page');
  const snapshot = { tool: 'browser_snapshot', input: { tabID: 'tab-1' } };
  const error = { message: '[browser.document_changed] The page navigated' };
  start(state, snapshot);
  recordResult(state, { ...snapshot, status: 'error', error });
  assert.equal(checkCall(state, snapshot), undefined);
  start(state, snapshot);
  recordResult(state, { ...snapshot, status: 'completed', result: { content: [{ type: 'text', text: 'Ready' }] } });
  assert.equal(checkCall(state, snapshot), undefined);
  const click = { tool: 'browser_click', input: { tabID: 'tab-1', ref: '@e1' } };
  recordResult(state, { ...click, status: 'error', error });
  assert.match(checkCall(state, click), /already failed/);
});

test('only a successful same-tab snapshot retry counts as recovery and survives through close', () => {
  const state = workflow('Inspect the browser');
  const read = { tool: 'browser.snapshot', input: { tabID: 'one' }, status: 'completed' };
  const calls = [{ ...read, status: 'error' }, { tool: 'browser.tabs.list', status: 'completed' }, read];
  const event = { tool: 'execute', status: 'completed', input: { code: 'return tools.browser.snapshot({tabID:"one"})' },
    result: { metadata: { toolCalls: calls }, content: [{ type: 'text', text: 'Heading' }] } };
  assert.equal(outcome(event), 'completed');
  recordResult(state, event);
  recordResult(state, { ...event, input: { code: 'return tools.browser.tabs.close({tabID:"one"})' },
    result: { metadata: { toolCalls: [{ tool: 'browser.tabs.close', status: 'completed' }] } } });
  const hints = [];
  recoveryContext(state, hints, []);
  assert.match(hints[0].text, /Recovered error: browser\.snapshot failed, then the snapshot retry succeeded/);
  calls[2] = { ...read, input: { tabID: 'two' } };
  assert.equal(outcome(event), 'failed');
  calls[2] = read;
  event.result.content[0].text = 'null';
  assert.equal(outcome(event), 'failed');
});

test('corrected browser scripts can revisit the same URL after two argument failures', () => {
  const state = workflow('Inspect a page');
  const call = body => ({ tool: 'execute', input: { code:
    'const tab = await tools.browser.tabs.open({url:"http://localhost:8000/demo"}); ' + body } });
  for (const ref of ['"Next"', 'find.ref']) {
    recordResult(state, { ...call('await tools.browser.click({tabID:tab.id,ref:' + ref + '})'),
      status: 'error', error: { message: 'Invalid arguments for tool "browser_click"' } });
  }
  const corrected = call('return (await tools.browser.snapshot({tabID:tab.id})).content');
  assert.equal(checkCall(state, corrected), undefined);
  start(state, corrected);
  assert.match(checkCall(state, call('return tab.id')), /pending/);
});

test('interrupted tab inspection releases its URL without replaying mixed scripts', async () => {
  const code = 'const tab = await tools.browser.tabs.open({ url: "https://example.test/page" });\n' +
    'const snap = await tools.browser.snapshot({ tabID: tab.id });\nreturn snap.content;';
  const probe = { tool: 'execute', id: 'original', input: { code } };
  const error = { message: 'Tool execution interrupted' };
  for (const mixed of [false, true]) {
    const state = workflow('Inspect a page');
    const input = mixed ? { code: 'await tools.browser.click({tabID:"t",ref:"@1"});' + code } : probe.input;
    start(state, { ...probe, input });
    assert.match(checkCall(state, probe), /pending/);
    await reconcile(state, async () => [{ content: [{ type: 'tool', id: probe.id,
      state: { status: 'error', input, error } }] }], Date.now(), true);
    if (mixed) assert.match(checkCall(state, probe), /pending/);
    else {
      assert.equal(checkCall(state, probe), undefined);
      assert.equal(state.recovery.last.status, 'interrupted');
      start(state, probe);
      recordResult(state, { ...probe, status: 'error', error });
      assert.equal(checkCall(state, probe), undefined);
    }
  }
});

test('consecutive pending notices retain the latest pair and respect user boundaries', () => {
  const messages = [];
  const value = 'Skipped. Operation already pending or unverified. Inspect its existing result before resubmitting.';
  for (let id = 1; id <= 46; id++) {
    if (id === 3) messages.push({ role: 'user', content: [] });
    messages.push({ role: 'assistant', content: [{ type: 'reasoning' },
      { type: 'tool-call', id, name: 'execute', input: { code: 'inspect()' } }] },
      { role: 'tool', content: [{ type: 'tool-result', id, result: { type: 'text', value } }] });
  }
  pageContext({}, messages);
  assert.deepEqual(messages.map(m => m.content.at(-1)?.id), [2, 2, undefined, 46, 46]);
});

test('repeated decisions collapse across tools without losing changed evidence or the transcript', () => {
  const pair = (name, id, input, value) => [
    { role: 'assistant', content: [{ type: 'reasoning', text: 'repeat ' + id }, { type: 'tool-call', name, input, id }] },
    { role: 'tool', content: [{ type: 'tool-result', id, result: { type: 'text', value } }] },
  ];
  const cycle = id => [...pair('shell', 's' + id, { command: 'pwd' }, 'here'),
    ...pair('custom_lookup', 'c' + id, { key: 'x' }, 'unchanged')];
  const history = [...cycle(1), ...cycle(2), ...cycle(3), ...pair('shell', 's4', { command: 'pwd' }, 'elsewhere')];
  const view = history.slice();
  pageContext({}, view);
  assert.deepEqual(view.map(m => m.content.at(-1).id), ['s3','s3','c3','c3','s4','s4']);
  assert.match(view[3].content[0].result.value, /3 identical cycles of 2/);
  assert.equal(view[0].content.length, 1);
  assert.equal(view.at(-1).content[0].result.value, 'elsewhere');
  assert.equal(history.length, 14);
  assert.equal(history[11].content[0].result.value, 'unchanged');
  assert.equal(history[8].content.length, 2);
  for (const change of ['input', 'result', 'pair', 'text']) {
    const calls = [...cycle(1), ...cycle(2)];
    if (change === 'input') calls[4].content[1].input.command = 'dir';
    if (change === 'result') calls[7].content[0].result.value = 'different';
    if (change === 'pair') calls[5].content[0].id = 'mismatch';
    if (change === 'text') calls[4].content.push({ type: 'text', text: 'New information' });
    pageContext({}, calls);
    assert.equal(calls.length, 8, change);
  }
});

test('same URL with changed arguments does not inherit retry warnings', () => {
  const state = workflow('Check local fixtures');
  const run = suffix => shell('check https://example.invalid/test?' + suffix);
  const warnings = [];
  const warn = text => warnings.push(text);
  recordResult(state, run('page=1'));
  recordResult(state, run('page=2'));
  assert.equal(checkCall(state, run('page=3'), assert.fail), undefined);
  assert.equal(checkCall(state, run('page=1'), warn), undefined);
  recordResult(state, run('page=1'));
  assert.equal(checkCall(state, run('page=1'), warn), undefined);
  assert.match(warnings[0], /previously failed/);
  assert.match(warnings[1], /failed twice/);
  recordResult(state, { ...run('page=1'), result: { metadata: { exit: 0 }, content: [] } });
  assert.equal(checkCall(state, run('page=1'), assert.fail), undefined);
  start(state, run('page=1'));
  assert.match(checkCall(state, run('page=1'), assert.fail), /pending/);
});
