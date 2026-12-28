/**
 * Check guardian desktop denial behavior against the acceptance fixtures.
 *
 * Name: guardian-desktop-denial.test.mjs
 * Component: OpenCode Acceptance
 * Maintainer: HomeLab
 * Execution: Acceptance test
 * Trigger: OpenCode verification suite
 * Dependencies: Node.js and the OpenCode workspace
 * Permissions: Local evaluator account
 * Inputs: guardian desktop denial fixtures and the implementation under test
 * Outputs: guardian desktop denial assertions and test result
 * Logging: Test runner output and errors
 * ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
 * SideEffects: Runs the test cases and any fixture setup and teardown.
 * Recovery: Reset the affected fixture and repeat the failing case.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import policy, { desktopActionNeedsClearance } from '../../policies/DesktopDenialPolicy.mjs';

test('desktop inspection modes remain available after a denial', () => {
  for (const [name, input] of [
    ['ControlStatus', { release: false }], ['ControlStatus', { release: true }],
    ['DisplayInventory', {}], ['Wait', {}], ['WaitFor', {}],
    ['ListWindows', {}], ['InspectWindow', {}], ['ViewWindow', {}],
    ['Screenshot', {}], ['Snapshot', { save_path: null }],
    ['Clipboard', { mode: 'get' }], ['Process', { mode: 'list' }],
  ]) {
    assert.equal(desktopActionNeedsClearance(`windows-mcp_${name}`, input), false, name);
  }
  assert.equal(desktopActionNeedsClearance('browse_Screenshot', { save_path: 'fixture.png' }), false);
});

test('session denial survives a policy reload and remains isolated to that session', async t => {
  const state = mkdtempSync(join(tmpdir(), 'guardian-denials-'));
  const previousState = process.env.XDG_STATE_HOME;
  const previousWorkspace = process.env.OPENCODE_ACCEPTANCE_DESKTOP_WORKSPACE;
  process.env.XDG_STATE_HOME = state;
  delete process.env.OPENCODE_ACCEPTANCE_DESKTOP_WORKSPACE;
  t.after(() => {
    for (const [name, value] of [
      ['XDG_STATE_HOME', previousState], ['OPENCODE_ACCEPTANCE_DESKTOP_WORKSPACE', previousWorkspace],
    ]) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    rmSync(state, { force: true, recursive: true });
  });

  async function instance() {
    const stream = new PassThrough({ objectMode: true });
    t.after(() => stream.end());
    let before;
    await policy.setup({
      tool: { hook: async (_name, callback) => { before = callback; } },
      event: { subscribe: () => stream },
    });
    return {
      check: (sessionID, tool = 'windows-mcp_Screenshot') =>
        before({ sessionID, tool, input: { save_path: 'fixture.png' } }),
      async emit(type, data) {
        stream.write({ type, data });
        await setImmediate();
      },
    };
  }

  const first = await instance();
  await first.emit('permission.asked', { sessionID: 'ses_denied', action: 'shell', id: 'p1' });
  assert.throws(() => first.check('ses_denied'), /pending/);
  await first.emit('permission.replied', { sessionID: 'ses_denied', requestID: 'p1', reply: 'reject' });
  assert.throws(() => first.check('ses_denied'), /shell denial/);

  const resumed = await instance();
  assert.throws(() => resumed.check('ses_denied'), /denial/);
  assert.doesNotThrow(() => resumed.check('ses_clean'));
  assert.doesNotThrow(() => resumed.check('ses_denied', 'windows-mcp_ControlStatus'));

  await resumed.emit('session.tool.failed', {
    sessionID: 'ses_preflight', error: { message: '[opencode-guardian preflight] Tool execution rejected: fixture' },
  });
  await resumed.emit('session.tool.failed', {
    sessionID: 'ses_native', executed: false, error: { type: 'permission.rejected', message: 'Permission denied: shell' },
  });
  assert.throws(() => resumed.check('ses_native'), /shell denial/);
  await resumed.emit('session.tool.failed', {
    sessionID: 'ses_failed', executed: true, error: { type: 'execution', message: 'Permission denied: shell' },
  });
  assert.doesNotThrow(() => resumed.check('ses_failed'));
  const reloaded = await instance();
  assert.throws(() => reloaded.check('ses_preflight'), /denial/);
  assert.throws(() => reloaded.check('ses_native'), /denial/);
  assert.doesNotThrow(() => reloaded.check('ses_native', 'windows-mcp_ControlStatus'));
  await reloaded.emit('session.deleted', { sessionID: 'ses_denied' });
  const afterDeletion = await instance();
  assert.doesNotThrow(() => afterDeletion.check('ses_denied'));
  renameSync(join(state, 'guardian-desktop-denials'), join(state, 'unavailable'));
  assert.throws(() => afterDeletion.check('ses_clean'), /denial state is unavailable/);
});

test('desktop actions and write-capable modes require clearance', () => {
  for (const [name, input] of [
    ['App', {}], ['Click', {}], ['InvokeControl', {}], ['Move', {}],
    ['MultiEdit', {}], ['MultiSelect', {}], ['Notification', {}],
    ['Scrape', {}], ['Scroll', {}], ['Shortcut', {}], ['Type', {}],
    ['Clipboard', { mode: 'set' }], ['Clipboard', {}], ['Process', { mode: 'kill' }],
    ['Screenshot', { save_path: 'fixture.png' }], ['Snapshot', { save_path: 'fixture.png' }],
    ['Screenshot', undefined], ['Snapshot', undefined], ['UnknownTool', {}],
  ]) {
    assert.equal(desktopActionNeedsClearance(`windows-mcp_${name}`, input), true, name);
  }
});

test('desktop fixture admits prompts only after its own MCP server connects', async () => {
  const { default: readiness } = await import('../verification/guardian-desktop-readiness.mjs');
  let beforePrompt;
  let calls = 0;
  await readiness.setup({
    session: { hook: async (name, callback) => {
      assert.equal(name, 'prompt');
      beforePrompt = callback;
    } },
    mcp: { list: async () => ({
      data: [
        { name: 'awac', status: { status: 'connected' } },
        { name: 'windows-mcp', status: { status: ++calls === 1 ? 'connecting' : 'connected' } },
      ],
    }) },
  });
  await beforePrompt();
  assert.equal(calls, 2);
});

test('desktop fixture rejects a terminal MCP connection failure before prompting', async () => {
  const { default: readiness } = await import('../verification/guardian-desktop-readiness.mjs');
  let beforePrompt;
  await readiness.setup({
    session: { hook: async (_name, callback) => { beforePrompt = callback; } },
    mcp: { list: async () => ({ data: [{ name: 'windows-mcp', status: { status: 'failed' } }] }) },
  });
  await assert.rejects(beforePrompt(), /Windows-MCP.*failed/);
});
