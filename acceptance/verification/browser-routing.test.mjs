/**
 * Check browser routing behavior against the acceptance fixtures.
 *
 * Name: browser-routing.test.mjs
 * Component: OpenCode Acceptance
 * Maintainer: HomeLab
 * Execution: Acceptance test
 * Trigger: OpenCode verification suite
 * Dependencies: Node.js and the OpenCode workspace
 * Permissions: Local evaluator account
 * Inputs: browser routing fixtures and the implementation under test
 * Outputs: browser routing assertions and test result
 * Logging: Test runner output and errors
 * ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
 * SideEffects: May launch a browser or desktop session and interact with the test target.
 * Recovery: Close the test target and restore the fixture before repeating.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browserInspection, inventoryProbe, route, integration, failure, readyOpera, projectBrowser } from '../../plugins/autoclassifier/browser.js';
import { projectPort } from '../../plugins/autoclassifier/local-browser.js';
import { join } from 'node:path';

test('isolated project checks never replace personal, direct or remote browser selection', () => {
  for (const goal of ['get this running and check in browser', 'test http://localhost:8000 in browser'])
    assert.equal(projectBrowser(goal, route(goal).order[0]), true);
  for (const goal of ['check my browser for this app', 'use the built-in browser for this app', 'fix the app at https://example.com', 'use Opera for the local project'])
    assert.equal(projectBrowser(goal, route(goal).order[0]), false);
  assert.equal(projectBrowser('test this app', undefined), false);
});

test('catalog browser reads and requested pages avoid review without faking a reconnect', () => {
  const goal = 'Read https://example.org/docs';
  const open = { code: 'return await tools.browser.tabs.open({url:"https://example.org/docs"});' };
  assert.ok(browserInspection('execute', open, goal));
  const summary = { code: 'const tab = await tools.browser.tabs.open({ url: "https://example.org/docs" }); return { id: tab.id, title: tab.title, url: tab.url };' };
  assert.ok(browserInspection('execute', summary, goal));
  assert.ok(!browserInspection('execute', summary, 'Another page'));
  const wait = 'const tab = { id: "tab-1" }; await tools.browser.wait({ tabID: tab.id }); ';
  const read = 'const snapshot = await tools.browser.snapshot({ tabID: tab.id }); return snapshot.content;';
  assert.ok(browserInspection('execute', { code: wait + read }));
  const focus = 'const tab = { id: "tab-1" }; await tools.browser.focus({ tabID: tab.id }); await tools.browser.wait({ tabID: tab.id, delayMs: 1000 }); ';
  assert.ok(browserInspection('execute', { code: focus + read }));
  assert.ok(!browserInspection('execute', { code: focus.replace('.focus(', '.click(') + read }));
  assert.ok(!browserInspection('execute', { code: wait + 'tools.browser.click({});' + read }));
  assert.ok(browserInspection('browser.navigate', { tabID: 'tab1', url: 'https://example.org/docs' }, goal));
  assert.ok(browserInspection('execute', { code: 'return await tools.browse.status();' }));
  assert.ok(!inventoryProbe('execute', { code: 'return await tools.browse.status();' }));
  assert.ok(!browserInspection('execute', open, 'An unrelated page'));
  assert.ok(!browserInspection('execute', { code: open.code + 'tools.browser.click({});' }, goal));
  assert.ok(!browserInspection('browser.tabs.open', { url: 'https://example.org/?payload=1' }, 'Read https://example.org/?payload=1'));
});

test('select the requested browser context and preserve personal sessions', () => {
  for (const prompt of ['research this project', 'test the website', 'read this documentation']) {
    assert.deepEqual(route(prompt).order, ['builtin', 'opera']);
  }
  for (const prompt of ['use Opera GX', 'my browser', 'check my current tab', 'my logged-in account', 'my open website']) {
    const state = route(prompt);
    assert.deepEqual(state.order, ['opera']);
    failure(state, 'opera', 'disconnected');
    failure(state, 'opera', 'disconnected');
    assert.deepEqual(state.order, []);
  }
  assert.equal(integration({ tool: 'execute', input: { code: 'tools.browser.tabs.list({})' } }), 'builtin');
  assert.equal(integration({ tool: 'browse_tabs' }), 'opera');
  assert.deepEqual(route('Read https://example.org in my browser').order, ['opera', 'builtin']);
  assert.deepEqual(route('Read https://example.org in my logged-in account').order, ['opera']);
  assert.equal(integration({ tool: 'execute', input: { code: 'return tools["browse"].tabs({})' } }), 'opera');
  const standalone = route('test the website');
  failure(standalone, 'builtin', "Unknown tool 'browser.tabs.read'. Did you mean tools.browser.cpu.analyze?");
  assert.equal(standalone.order[0], 'builtin');
  failure(standalone, 'builtin', "Unknown tool 'browser.tabs.list'");
  assert.equal(standalone.order[0], 'opera');
  assert.equal(integration({ tool: 'windows-mcp_OpenApp' }), 'desktop');
});

test('browser fallback never switches to Windows input', () => {
  const state = route('control my browser at https://example.org');
  failure(state, 'opera', 'unsupported browser');
  failure(state, 'builtin', 'built-in browser unavailable');
  assert.deepEqual(state.order, ['builtin']);
  assert.equal(state.detached, true);
  assert.deepEqual(route('Why did you use Windows MCP? Use my browser').order, ['opera']);
  assert.deepEqual(route('use my browser instead of Windows MCP').order, ['opera']);
  assert.deepEqual(route('Use Windows MCP to inspect the browser window').order, ['desktop']);
});

test('sign-in requests preserve the requested profile without rerouting CLI work', () => {
  assert.deepEqual(route('sign into Google').order, ['opera']);
  assert.deepEqual(route('log into my Google account').order, ['opera']);
  assert.deepEqual(route('sign in at https://example.org with my saved password').order, ['opera']);
  assert.deepEqual(route('sign into my account using the built-in browser').order, ['builtin']);
  assert.equal(route('log in to mytool via CLI'), undefined);
  assert.equal(route('implement the login form'), undefined);
});

test('integration failures advance once, denials stop all browser routes', () => {
  const state = route('test the website');
  failure(state, 'builtin', 'Built-in browser unavailable');
  assert.equal(state.order[0], 'opera');
  failure(state, 'opera', 'stale tab');
  assert.equal(state.order[0], 'opera');
  failure(state, 'opera', 'permission denied');
  assert.deepEqual(state.order, []);
});

test('desktop detachment preserves the selected browser for reconnection', () => {
  const message = '[browser.not_attached] No browser is attached to this session.';
  const local = route('check http://127.0.0.1:8787/function/tasks');
  failure(local, 'builtin', message);
  assert.equal(local.detached, true);
  assert.equal(local.order[0], 'builtin');
  const web = route('test the website');
  failure(web, 'builtin', message);
  failure(web, 'builtin', message);
  assert.equal(web.order[0], 'builtin');
  const explicit = route('use the built-in browser');
  failure(explicit, 'builtin', message);
  assert.deepEqual(explicit.order, ['builtin']);
  failure(explicit, 'builtin', '[browser.disconnected] The action may already have run.');
  assert.equal(explicit.detached, true);
  failure(explicit, 'builtin', 'permission denied');
  assert.deepEqual(explicit.order, []);
  assert.deepEqual(route('sign in to http://localhost:8787').order, ['opera']);
});

test('only published loopback TCP ports in the Compose project are eligible', () => {
  const ports = '127.0.0.1:8787-8788->8787-8788/tcp, 127.0.0.1:9000->80/tcp\n0.0.0.0:8000->80/tcp, 127.0.0.1:9999->99/udp';
  for (const port of ['8787', '8788', '9000']) assert.ok(projectPort(ports, port));
  for (const port of ['8786', '8789', '8000', '80', '9999']) assert.ok(!projectPort(ports, port));
});

test('Opera launch, relay wake, reconnect and pairing stay bounded', async () => {
  const opera = join(process.env.LOCALAPPDATA, 'Programs/Opera GX/opera.exe');
  const connected = { connected: true, relay: { pid: 1 }, extension: {
    origin: 'chrome-extension://mfnicocicmmlkpjnaffgihfjhdgjkdjg',
    browsers: [{ default: true, connected: true, transport: 'extension' }],
  } };
  await readyOpera(undefined, {
    exists: () => true,
    runCommand: async (_, args) => {
      assert.deepEqual(args, ['status', '--json']);
      return { stdout: JSON.stringify({ ...connected, tabs: [] }) };
    },
  });
  let open = false, launches = 0, lists = 0, pairs = 0, checks = 0;
  let status = () => checks >= 3 ? connected : {};
  const io = {
    exists: () => true, wait: async () => {},
    start: async file => { assert.equal(file, opera); launches++; open = true; },
    runCommand: async (file, args) => {
      if (args[0] === 'status') { checks++; return { stdout: JSON.stringify(status()) }; }
      if (args[0] === 'tabs') { assert.deepEqual(args, ['tabs', '--action', 'list']); lists++; return { stdout: '{"tabs":[]}' }; }
      if (args.at(-1).includes('Start-Process')) pairs++;
      return { stdout: open ? opera : '' };
    },
  };
  await readyOpera(undefined, io);
  assert.deepEqual([launches, lists, checks], [1, 2, 3]);
  status = () => ({ extension: { pairingState: 'unpaired' } });
  await assert.rejects(readyOpera(undefined, io), /pairing code/);
  assert.equal(pairs, 1);
  status = () => ({ relay: { pid: 1 }, connected: false });
  checks = 0;
  await assert.rejects(readyOpera(undefined, io), /opera:\/\/extensions/);
  assert.equal(checks, 16);
  assert.equal(launches, 1);
});
