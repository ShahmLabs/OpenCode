import { test } from 'node:test';
import assert from 'node:assert/strict';
import { route, integration, failure } from '../../plugins/autoclassifier/browser.js';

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
