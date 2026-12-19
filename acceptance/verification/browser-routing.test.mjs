import { test } from 'node:test';
import assert from 'node:assert/strict';
import { route, integration, failure, readyOpera } from '../../plugins/autoclassifier/browser.js';
import { join } from 'node:path';

test('select the requested browser context and preserve personal sessions', () => {
  for (const prompt of ['research this project', 'test the website', 'read this documentation']) {
    assert.deepEqual(route(prompt).order, ['builtin', 'opera', 'desktop']);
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
  assert.deepEqual(route('Read https://example.org in my browser').order, ['opera', 'builtin', 'desktop']);
  assert.deepEqual(route('Read https://example.org in my logged-in account').order, ['opera']);
  const standalone = route('test the website');
  failure(standalone, 'builtin', "Unknown tool 'browser.tabs.list'");
  assert.equal(standalone.order[0], 'opera');
  assert.equal(integration({ tool: 'windows-mcp_OpenApp' }), 'desktop');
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

test('Opera launch, relay wake, reconnect and pairing stay bounded', async () => {
  const opera = join(process.env.LOCALAPPDATA, 'Programs/Opera GX/opera.exe');
  const connected = { connected: true, relay: { pid: 1 }, extension: {
    origin: 'chrome-extension://mfnicocicmmlkpjnaffgihfjhdgjkdjg',
    browsers: [{ default: true, connected: true, transport: 'extension' }],
  } };
  let open = false, launches = 0, lists = 0, pairs = 0, checks = 0;
  let status = () => checks >= 3 ? connected : {};
  const io = {
    exists: () => true, wait: async () => {},
    start: async file => { assert.equal(file, opera); launches++; open = true; },
    runCommand: async (file, args) => {
      if (args[0] === 'status') { checks++; return { stdout: JSON.stringify(status()) }; }
      if (args[0] === 'tabs') { lists++; return { stdout: '{"tabs":[]}' }; }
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
