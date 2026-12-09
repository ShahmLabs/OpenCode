import assert from 'node:assert/strict';
import test from 'node:test';
import policy, { shellDecision } from '../../ShellPolicy.mjs';

test('only a complete recognized inspection gains automatic approval', () => {
  const safe = 'git rev-parse --short=12 HEAD';
  assert.equal(shellDecision(safe, [safe]), 'allow');
  assert.equal(shellDecision(`${safe} > result.txt`, [safe]), 'ask');
  assert.equal(shellDecision(`${safe}; npm test`, [safe, 'npm test']), 'ask');
  assert.equal(shellDecision(undefined, [safe]), 'ask');
  assert.equal(shellDecision('npm test', ['npm test']), 'ask');
  assert.equal(shellDecision('git reset --hard HEAD', ['git reset --hard HEAD']), 'deny');
});

test('new local inspection commands qualify through a literal argument check', () => {
  for (const command of ['Get-ChildItem -Name', 'Get-Item -LiteralPath src/parser.js', "Test-Path -LiteralPath 'tests/unit tests'"]) {
    assert.equal(shellDecision(command, [command]), 'allow', command);
  }
  for (const command of [
    'Get-ChildItem -Recurse', 'Get-Item -LiteralPath ../private.txt',
    'Get-Item -LiteralPath HKLM:/Software', String.raw`Test-Path -LiteralPath \\server\share`,
    'Get-Item -LiteralPath src/CON.txt', 'Get-Item -LiteralPath $env:TEMP',
    'Get-ChildItem -Name > files.txt', 'Get-ChildItem -Name | Set-Content files.txt',
  ]) {
    assert.equal(shellDecision(command, [command]), 'ask', command);
  }
  assert.equal(shellDecision('Get-ChildItem -Name; git clean -fd', ['Get-ChildItem -Name', 'git clean -fd']), 'deny');
});

test('the permission hook matches a shell call and preserves explicit decisions', async () => {
  const hooks = new Map();
  const hook = async (name, handler) => hooks.set(name, handler);
  await policy.setup({ tool: { hook }, permission: { hook } });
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
});
