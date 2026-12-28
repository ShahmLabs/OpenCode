/**
 * Check shell policy behavior against the acceptance fixtures.
 *
 * Name: shell-policy.test.mjs
 * Component: OpenCode Acceptance
 * Maintainer: HomeLab
 * Execution: Acceptance test
 * Trigger: OpenCode verification suite
 * Dependencies: Node.js and the OpenCode workspace
 * Permissions: Local evaluator account
 * Inputs: shell policy fixtures and the implementation under test
 * Outputs: shell policy assertions and test result
 * Logging: Test runner output and errors
 * ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
 * SideEffects: Runs the test cases and any fixture setup and teardown.
 * Recovery: Reset the affected fixture and repeat the failing case.
 */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os, { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import policy, { shellDecision, reviewedResource } from '../../policies/ShellPolicy.mjs';

test.beforeEach(t => t.mock.method(os, 'freemem', () => 4 * 1024 ** 3));

test('Code Mode counts live tabs and serializes concurrent opens', async () => {
  const hooks = new Map();
  const hook = async (name, handler) => hooks.set(name, handler);
  await policy.setup({ tool: { hook }, permission: { hook } });
  const event = { sessionID: 'a', id: 'open', tool: 'execute', input: {
    code: 'return Promise.allSettled([tools.browser.tabs.open({}), tools.browser.tabs.open({})])',
  } };
  hooks.get('execute.before')(event);
  const tabs = [{}, {}];
  const tools = { browser: { tabs: {
    list: async () => ({ tabs: [...tabs] }),
    open: async () => tabs.push({}),
  } } };
  const AsyncFunction = (async () => {}).constructor;
  const results = await new AsyncFunction('tools', event.input.code)(tools);
  assert.deepEqual(results.map(result => result.status), ['fulfilled', 'rejected']);
  assert.equal(tabs.length, 3);
  hooks.get('execute.after')(event);
  tabs.splice(0, 3, { id: 'existing', url: 'https://example.org/' });
  event.input.code = 'return tools.browser.tabs.open({url:"https://example.org/"})';
  hooks.get('execute.before')(event);
  assert.equal((await new AsyncFunction('tools', event.input.code)(tools)).id, 'existing');
  assert.equal(tabs.length, 1);
  hooks.get('execute.after')(event);
});

test('Code Mode reuses live tabs across calls, including redirects and a full tab bar', async () => {
  const hooks = {};
  const hook = async (name, fn) => { hooks[name] = fn; };
  await policy.setup({ tool: { hook }, permission: { hook } });
  const live = [];
  let opens = 0, moves = 0, focusedTabID = null;
  const tools = { browser: {
    tabs: {
      list: async () => ({ tabs: live, focusedTabID }),
      focus: async ({ tabID }) => { focusedTabID = tabID; },
      open: async ({ url }) => {
        const tab = { id: 'tab-' + ++opens, url };
        focusedTabID = tab.id;
        live.push(tab);
        return tab;
      },
    },
    navigate: async ({ tabID, url }) => {
      moves++;
      live.find(t => t.id === tabID).url = url;
    },
  } };
  async function visit(url, focus) {
    const event = { sessionID: 'demo', id: 'open', tool: 'execute',
      input: { code: 'return tools.browser.tabs.open(' + JSON.stringify({ url, focus }) + ')' } };
    hooks['execute.before'](event);
    try { return await new (async () => {}).constructor('tools', 'URL', event.input.code)(tools, undefined); }
    finally { hooks['execute.after'](event); }
  }
  const origin = 'http://127.0.0.1:8787';
  const first = await visit(origin + '/');
  assert.equal((await visit(origin)).id, first.id);
  assert.equal(moves, 0);
  assert.equal((await visit(origin + '/settings')).id, first.id);
  live[0].url = origin + '/login';
  assert.equal((await visit(origin + '/settings/llm')).id, first.id);
  assert.equal(opens, 1);
  assert.equal(moves, 2);
  await visit('http://127.0.0.1:8788/');
  await visit('https://127.0.0.1:8787/');
  assert.equal((await visit(origin + '/settings/llm', false)).id, first.id);
  assert.notEqual(focusedTabID, first.id);
  assert.equal((await visit(origin + '/settings?view=all')).id, first.id);
  assert.equal(focusedTabID, first.id);
  assert.equal(moves, 3);
  assert.equal(opens, 3);
  await assert.rejects(visit('http://127.0.0.1:8789/'), /Three browser tabs/);
  live.shift();
  assert.notEqual((await visit(origin)).id, first.id);
});

test('a document change retries only the snapshot and never replays navigation', async () => {
  const hooks = {};
  const hook = async (name, fn) => { hooks[name] = fn; };
  await policy.setup({ tool: { hook }, permission: { hook } });
  const event = { sessionID: 'test', id: 'read', tool: 'execute', input: {
    code: 'const t = await tools.browser.tabs.open({url:"https://example.org/a"}); return tools.browser.snapshot({tabID:t.id})',
  } };
  hooks['execute.before'](event);
  const run = new (async () => {}).constructor('tools', event.input.code);
  const tab = { id: 'one', url: 'https://example.org/' };
  const calls = [];
  const browser = {
    tabs: { open: assert.fail, list: async () => { calls.push('list'); return { tabs: [tab] }; } },
    navigate: async () => { calls.push('navigate'); },
    snapshot: async ({ tabID }) => {
      calls.push(tabID);
      if (calls.length === 3) throw new Error('[browser.document_changed]');
      return 'ready';
    },
  };
  assert.equal(await run({ browser }), 'ready');
  assert.deepEqual(calls, ['list', 'navigate', 'one', 'list', 'one']);
  for (const reason of ['[browser.document_changed]', 'permission denied']) {
    calls.length = 0;
    browser.snapshot = async () => { calls.push('read'); throw new Error(reason); };
    await assert.rejects(run({ browser }), { message: reason });
    assert.equal(calls.length, reason === 'permission denied' ? 3 : 5);
  }
  hooks['execute.after'](event);
});

test('stale actions refresh the same tab without replaying earlier writes or continuing the batch', async () => {
  const hooks = {};
  const hook = async (name, fn) => { hooks[name] = fn; };
  await policy.setup({ tool: { hook }, permission: { hook } });
  const event = { sessionID: 'test', id: 'batch', tool: 'execute', input: { code:
    'await tools.browser.scroll({tabID:"one",amount:-300}); await tools.browser.click({tabID:"one",ref:"@e1"});' +
    'await tools.browser.fill({tabID:"one",ref:"@e2",text:"value"}); await tools.browser.click({tabID:"one",ref:"@e3"})' } };
  hooks['execute.before'](event);
  const run = new (async () => {}).constructor('tools', event.input.code);
  const seen = [];
  const browser = {
    scroll: input => seen.push(input), click: input => seen.push(input.ref),
    fill: input => { seen.push(input.ref); throw new Error('[browser.stale_ref] detached'); },
    snapshot: input => { seen.push(input.tabID); return { content: '@e4 [textbox]' }; },
  };
  await assert.rejects(run({ browser }), /stale_ref.*\n@e4/);
  assert.deepEqual(seen, [{ tabID: 'one', deltaY: -300 }, '@e1', '@e2', 'one']);
  browser.click = () => { throw new Error('permission denied'); };
  await assert.rejects(run({ browser }), /permission denied/);
  assert.equal(seen.length, 5);
  hooks['execute.after'](event);
});

test('missing browser, abort and unrelated scripts do not poison later calls', async () => {
  const hooks = {};
  const hook = async (name, fn) => { hooks[name] = fn; };
  await policy.setup({ tool: { hook }, permission: { hook } });
  const controller = new AbortController();
  function run(code, tools, id, signal) {
    const event = { tool: 'execute', input: { code }, sessionID: 'test', id, signal };
    hooks['execute.before'](event);
    return new (async () => {}).constructor('tools', event.input.code)(tools);
  }
  assert.equal(await run('return "browser"', {}, 'plain'), 'browser');
  const code = 'return tools.browser.tabs.open({})';
  await assert.rejects(run(code, {}, 'first', controller.signal), /Built-in browser unavailable/);
  controller.abort();
  const tabs = Object.freeze({ list() { return []; }, open() { return this === tabs; } });
  assert.equal(await run(code, { browser: { tabs } }, 'second'), true);
  hooks['execute.after']({ tool: 'execute', sessionID: 'test', id: 'second', status: 'error' });
  assert.equal(await run(code, { browser: { tabs } }, 'third'), true);
});

test('a disconnected inventory cannot open a tab and idle only releases its own abandoned call', async () => {
  const hooks = {};
  const hook = async (name, fn) => { hooks[name] = fn; };
  await policy.setup({ tool: { hook }, permission: { hook }, session: { hook } });
  const call = id => ({ sessionID: 'a', id, tool: 'execute', input: { code: 'return tools.browser.tabs.open({})' } });
  const first = call('first');
  hooks['execute.before'](first);
  const tabs = { list: async () => ({ connected: false, tabs: [] }), open: assert.fail };
  await assert.rejects(new (async () => {}).constructor('tools', first.input.code)({ browser: { tabs } }), /not_attached/);
  hooks['experimental.idle']({ sessionID: 'other', background: [] });
  assert.throws(() => hooks['execute.before'](call('blocked')), /Wait/);
  hooks['experimental.idle']({ sessionID: 'a', background: [] });
  hooks['execute.before'](call('second'));
  hooks['execute.after'](first);
  assert.throws(() => hooks['execute.before'](call('third')), /Wait/);
});

test('classifier redirects release the original shell and browser reservations', async () => {
  const hooks = {};
  const hook = async (name, fn) => { hooks[name] = fn; };
  await policy.setup({ tool: { hook }, permission: { hook } });
  const shell = id => ({ sessionID: 'skip', id, tool: 'shell', input: { command: 'pwd' } });
  const script = { sessionID: 'skip', id: 'browser', tool: 'execute', input: { code: 'return tools.browser.tabs.list({})' } };
  for (const call of [shell('one'), shell('two'), script]) {
    hooks['execute.before'](call);
    hooks['execute.after']({ ...call, tool: 'classifier_skipped', status: 'completed' });
  }
  const permission = { sessionID: 'skip', source: { type: 'tool', id: 'one' }, action: 'shell', effect: 'ask', resources: ['pwd'] };
  hooks.evaluate(permission);
  assert.equal(permission.effect, 'ask');
  hooks['execute.before'](shell('three'));
  hooks['execute.before']({ ...script, id: 'next' });
});

test('five shells fit at the 1 GiB floor and idle frees abandoned slots', async () => {
  const hooks = {};
  const hook = async (key, fn) => { hooks[key] = fn; };
  await policy.setup({ tool: { hook }, permission: { hook }, session: { hook } });
  os.freemem.mock.mockImplementation(() => 1024 ** 3);
  const event = { sessionID: 'low', tool: 'shell', input: { command: 'pwd' } };
  for (let i = 1; i <= 5; i++)
    assert.equal(hooks['execute.before']({ ...event, id: String(i) }), undefined);
  const next = hooks['execute.before']({ ...event, id: 'six' });
  assert.ok(next instanceof Promise);
  hooks['experimental.idle']({ sessionID: 'low', background: [] });
  await next;
});

test('a sixth shell waits for cancellation while background jobs retain slots', async () => {
  const hooks = new Map();
  const hook = async (name, handler) => hooks.set(name, handler);
  await policy.setup({ tool: { hook }, permission: { hook } });
  const shell = id => ({ sessionID: 'b', id, tool: 'shell', input: { command: 'pwd', background: true } });
  const first = shell('first');
  hooks.get('execute.before')(first);
  assert.equal(first.input.timeout, 300000);
  hooks.get('execute.after')({ ...first, result: { output: { shellID: 'running', pid: process.pid } } });
  hooks.get('execute.before')(shell('second'));
  const controller = new AbortController();
  hooks.get('execute.before')({ ...shell('third'), signal: controller.signal });
  for (const id of ['fourth','fifth']) hooks.get('execute.before')(shell(id));
  const sixth = hooks.get('execute.before')(shell('sixth'));
  assert.ok(sixth instanceof Promise);
  controller.abort();
  await sixth;
  assert.throws(() => hooks.get('execute.before')({ ...first, input: { command: 'git commit --amend -m "updates"' } }), /Conventional Commit/);
  hooks.get('execute.after')(shell('second'));
  await hooks.get('execute.before')({ ...shell('amend'), input: { command: 'git commit --amend -m "fix(ui): restore focus"' } });
  os.freemem.mock.mockImplementation(() => 1024 ** 3 - 1);
  assert.throws(() => hooks.get('execute.before')(shell('low')), /1 GiB/);
  assert.throws(() => hooks.get('execute.before')({ ...shell('critical'), input: { command: 'pwd' } }), /critical memory/);
});

test('only a complete recognized inspection gains automatic approval', () => {
  const safe = 'Get-Location';
  assert.equal(shellDecision(safe, [safe]), 'allow');
  assert.equal(shellDecision(`${safe} > result.txt`, [safe]), 'ask');
  assert.equal(shellDecision(`${safe}; npm test`, [safe, 'npm test']), 'ask');
  assert.equal(shellDecision(undefined, [safe]), 'ask');
  assert.equal(shellDecision('npm test', ['npm test']), 'ask');
  assert.equal(shellDecision('git reset --hard HEAD', ['git reset --hard HEAD']), 'deny');
});

test('clock observations and bounded waits require an exact standalone command', () => {
  for (const cmd of ['Get-Date', 'Get-TimeZone', 'Start-Sleep 1', 'Start-Sleep -Seconds 15']) {
    assert.equal(shellDecision(cmd, [cmd]), 'allow');
    assert.equal(shellDecision(cmd, [cmd, 'another']), 'ask');
    assert.equal(shellDecision(cmd + '; other', [cmd + '; other']), 'ask');
  }
  for (const cmd of ['Start-Sleep 100', 'Get-Date > file', 'Get-Date | other', 'Start-Sleep $delay'])
    assert.equal(shellDecision(cmd, [cmd]), 'ask');
});

test('new local inspection commands require a regular workspace path', async t => {
  const fixture = mkdtempSync(join(tmpdir(), 'opencode-policy-'));
  t.after(() => rmSync(fixture, { recursive: true, force: true }));
  const workspace = join(fixture, 'workspace');
  const separate = join(fixture, 'separate');
  mkdirSync(join(workspace, 'src'), { recursive: true });
  mkdirSync(join(workspace, 'tests', 'unit tests'), { recursive: true });
  mkdirSync(separate);
  writeFileSync(join(workspace, 'src', 'parser.js'), '');
  writeFileSync(join(separate, 'fixture.txt'), '');
  symlinkSync(separate, join(workspace, 'linked'), 'junction');
  for (const command of [
    'Get-ChildItem -Name', 'Get-Item -LiteralPath src/parser.js', "Test-Path -LiteralPath 'tests/unit tests'",
    'git branch --show-current', 'git rev-parse --short=12 HEAD', 'git --no-pager log --oneline -5',
    'git --no-optional-locks -c core.fsmonitor=false status --short --branch',
  ]) {
    assert.equal(shellDecision(command, [command], workspace), 'allow', command);
    assert.equal(shellDecision(command, [command]), 'ask', command);
  }
  for (const command of [
    'Get-ChildItem -Recurse', 'Get-Item -LiteralPath ../private.txt', 'git --no-pager log --oneline -5; git push',
    'Get-Item -LiteralPath HKLM:/Software', String.raw`Test-Path -LiteralPath \\server\share`,
    'Get-Item -LiteralPath src/CON.txt', 'Get-Item -LiteralPath $env:TEMP',
    'Get-ChildItem -Name > files.txt', 'Get-ChildItem -Name | Set-Content files.txt',
    'Get-Item -LiteralPath linked/fixture.txt', 'Get-Item -LiteralPath src/absent.js',
  ]) {
    assert.equal(shellDecision(command, [command], workspace), 'ask', command);
  }
  assert.equal(shellDecision('Get-ChildItem -Name', ['Get-ChildItem -Name'], join(workspace, 'linked')), 'ask');
  assert.equal(shellDecision('git branch --show-current', ['git branch --show-current'], join(workspace, 'linked')), 'ask');
  assert.equal(shellDecision('Get-ChildItem -Name; git clean -fd', ['Get-ChildItem -Name', 'git clean -fd']), 'deny');
  const hooks = new Map();
  const hook = async (name, handler) => hooks.set(name, handler);
  await policy.setup({ location: { directory: workspace }, tool: { hook }, permission: { hook } });
  const command = 'Get-Item -LiteralPath src/parser.js';
  const invocation = { sessionID: 'workspace-test', id: 'inspect', tool: 'shell', input: { command, workdir: workspace } };
  const event = { sessionID: invocation.sessionID, action: 'shell', effect: 'ask', resources: [command],
    source: { type: 'tool', id: invocation.id } };
  hooks.get('execute.before')(invocation);
  hooks.get('evaluate')(event);
  assert.equal(event.effect, 'allow');
  hooks.get('execute.after')(invocation);
  hooks.get('execute.before')({ ...invocation, input: { ...invocation.input, cwd: separate } });
  event.effect = 'ask';
  hooks.get('evaluate')(event);
  assert.equal(event.effect, 'ask');
  hooks.get('execute.before')({ ...invocation, input: { command } });
  hooks.get('evaluate')(event);
  assert.equal(event.effect, 'allow');
  hooks.get('execute.before')({ ...invocation, input: { command: 'Get-ChildItem -Name', workdir: separate } });
  event.effect = 'ask';
  event.resources = ['Get-ChildItem -Name'];
  hooks.get('evaluate')(event);
  assert.equal(event.effect, 'ask');
  const git = 'git rev-parse --show-toplevel';
  hooks.get('execute.before')({ ...invocation, input: { command: git, cwd: separate } });
  event.effect = 'ask';
  event.resources = [git];
  hooks.get('evaluate')(event);
  assert.equal(event.effect, 'ask');
  hooks.get('execute.before')({ ...invocation, input: { command: git, cwd: workspace, workdir: separate } });
  event.effect = 'ask';
  hooks.get('evaluate')(event);
  assert.equal(event.effect, 'ask');
});

test('the permission hook matches a shell call and preserves explicit decisions', async () => {
  const hooks = new Map();
  const hook = async (name, handler) => hooks.set(name, handler);
  await policy.setup({ location: { directory: process.cwd() }, tool: { hook }, permission: { hook } });
  const before = hooks.get('execute.before');
  const after = hooks.get('execute.after');
  const evaluate = hooks.get('evaluate');
  const command = 'git branch --show-current';
  const invocation = { sessionID: 'session-a', id: 'call-a', tool: 'shell', input: { command } };
  const source = { type: 'tool', id: 'call-a' };
  const event = { sessionID: 'session-a', action: 'shell', effect: 'ask', resources: [command], source };

  before(invocation);
  const otherSession = { ...event, sessionID: 'session-b' };
  evaluate(otherSession);
  assert.equal(otherSession.effect, 'ask');
  const blocked = { ...event, effect: 'deny' };
  evaluate(blocked);
  assert.equal(blocked.effect, 'deny');
  evaluate(event);
  assert.equal(event.effect, 'allow');
  after(invocation);
  const ended = { ...event, effect: 'ask' };
  evaluate(ended);
  assert.equal(ended.effect, 'ask');
  assert.match(ended.message, /No active shell call/);
  const approved = { ...event, effect: 'allow', resources: ['git --version'] };
  evaluate(approved);
  assert.equal(approved.effect, 'allow');
  const dangerous = { ...approved, resources: ['git reset --hard HEAD'] };
  evaluate(dangerous);
  assert.equal(dangerous.effect, 'deny');
  assert.match(dangerous.message, /safe alternative/);
  assert.match(dangerous.message, /discard local work/);
  for (const [command, reason] of [['Restart-Computer', /interrupt the computer/], ['rm -rf work', /directory tree/]]) {
    const denied = { ...approved, resources: [command] };
    evaluate(denied);
    assert.equal(denied.effect, 'deny');
    assert.match(denied.message, reason);
  }
});

test('terminal browser history releases an abandoned owner without unlocking an active call', async () => {
  const hooks = {};
  const hook = async (name, fn) => { hooks[name] = fn; };
  const part = { type: 'tool', id: 'abandoned', state: { status: 'running' } };
  await policy.setup({ tool: { hook }, permission: { hook }, session: { hook, context: async () => [{ content: [part] }] } });
  const call = id => ({ sessionID: 'demo', id, tool: 'execute', input: { code: 'return tools.browser.tabs.list({})' } });
  hooks['execute.before'](call('abandoned'));
  await hooks.context({ sessionID: 'demo' });
  assert.throws(() => hooks['execute.before'](call('concurrent')), /Wait/);
  part.state.status = 'error';
  await hooks.context({ sessionID: 'other' });
  assert.throws(() => hooks['execute.before'](call('unrelated')), /Wait/);
  await hooks.context({ sessionID: 'demo' });
  hooks['execute.before'](call('next'));
  hooks['execute.after'](call('abandoned'));
  assert.throws(() => hooks['execute.before'](call('late')), /Wait/);
});

test('version observation requires a single installed binary with no shadowing', { skip: process.platform !== 'win32' }, t => {
  const dir = mkdtempSync(join(tmpdir(), 'version-check-'));
  const original = { PATH: process.env.PATH, ProgramFiles: process.env.ProgramFiles };
  t.after(() => {
    Object.assign(process.env, original);
    rmSync(dir, { recursive: true, force: true });
  });
  const root = join(dir, 'installed');
  mkdirSync(root);
  writeFileSync(join(root, 'example.exe'), '');
  process.env.ProgramFiles = root;
  process.env.PATH = [dir, root].join(';');
  const decide = command => shellDecision(command, [command], dir);
  assert.equal(decide('example --version'), 'allow');
  for (const command of ['example --version; other', 'example --version > file', 'unknown --version', '.\\example --version'])
    assert.equal(decide(command), 'ask');
  writeFileSync(join(dir, 'example.ps1'), '');
  assert.equal(decide('example --version'), 'ask');
});

test('parser ignores hashes in strings and does not reduce compound commands to a prefix',
  { skip: process.platform !== 'win32' }, async () => {
    for (const text of ["Write-Output 'name # value'", 'Get-Date; Get-Location # note', 'Get-Date | Out-String # note',
      'Get-Date > example.txt # note', 'Get-Date # note\nGet-Location', "Write-Output 'unterminated # note"]) {
      assert.equal(await reviewedResource(text), undefined, text);
    }
  });
