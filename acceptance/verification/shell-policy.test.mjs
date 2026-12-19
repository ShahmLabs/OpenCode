import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os, { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import policy, { shellDecision } from '../../ShellPolicy.mjs';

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
  tabs.splice(0, 3, { url: 'https://example.org/' });
  event.input.code = 'return tools.browser.tabs.open({url:"https://example.org/"})';
  hooks.get('execute.before')(event);
  await assert.rejects(new AsyncFunction('tools', event.input.code)(tools), /already open/);
  assert.equal(tabs.length, 1);
  hooks.get('execute.after')(event);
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

test('under pressure only one foreground command runs and idle frees an abandoned slot', async () => {
  const hooks = {};
  const hook = async (key, fn) => { hooks[key] = fn; };
  await policy.setup({ tool: { hook }, permission: { hook }, session: { hook } });
  os.freemem.mock.mockImplementation(() => 1.65 * 1024 ** 3);
  const event = { sessionID: 'low', tool: 'shell', input: { command: 'pwd' } };
  assert.equal(hooks['execute.before']({ ...event, id: 'one' }), undefined);
  const next = hooks['execute.before']({ ...event, id: 'two' });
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
  os.freemem.mock.mockImplementation(() => 1.5 * 1024 ** 3);
  assert.throws(() => hooks.get('execute.before')(shell('low')), /foreground/);
  os.freemem.mock.mockImplementation(() => 0.8 * 1024 ** 3);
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
