/**
 * Summary: Select a browser route and classify integration failures.
 * Description: Choose the browser integration from the user goal and tool event. Classify connection and control failures for the caller.
 * Name: browser.js
 * Component: OpenCode
 * Maintainer: HomeLab
 * Execution: Imported module
 * Trigger: autoclassifier plugin hooks
 * Parameters: route(goal) takes the request text. Integration checks take tool events. readyOpera uses the host runner and filesystem by default.
 * Dependencies: OpenCode and the local JavaScript runtime
 * Permissions: Current user with access to the managed workspace
 * Inputs: Browser request and integration status
 * Outputs: Routing decision or control error
 * Logging: Caller diagnostics and errors
 * ExitCodes: Module errors propagate to the host
 * SideEffects: Can launch a browser integration process.
 * Recovery: Check the requested route and current browser session before retrying.
 * Example: route('Open the website in Opera')
 */
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const run = promisify(execFile);
const personal = /\b(?:opera(?: gx)?|my (?:current |existing |open |logged[- ]in )?(?:browser|tab|website|account|session)|browse extension|logged[- ]in (?:account|session))\b/i;
const web = /\b(?:browse|browser|website|webpage|research|documentation|web search|online|https?:\/\/)/i;
export const signIn = /\b(?:(?:sign|log)[ -]?in(?:to)?|authenticate|credentials?|password|api key)\b/i;

export function route(goal) {
  const desktop = /\b(?:windows[ -]mcp|native windows app|desktop control)\b/i;
  const explicitDesktop = /(?:^|\b(?:use|via|with|using|resume|enable)\s+)(?:windows[ -]mcp|desktop control)\b/i;
  const browserOnly = /\b(?:instead of|rather than|not|without|avoid|stop|never use|do not use|don't use|why (?:did you use|are you using))\s+(?:using\s+)?(?:windows[ -]mcp|desktop control)\b/i;
  if (desktop.test(goal) && !browserOnly.test(goal) && (!web.test(goal) || explicitDesktop.test(goal)))
    return { order: ['desktop'] };
  if (/\b(?:built[- ]in|in[- ]app) browser\b/i.test(goal)) return { order: ['builtin'] };
  if (signIn.test(goal) && /\b(?:my (?:[\w.-]+ ){0,3}(?:account|browser|profile|session)|saved (?:login|password)|password manager|opera(?: gx)?)\b/i.test(goal))
    return { order: ['opera'] };
  if (personal.test(goal)) {
    const portable = /https?:\/\//i.test(goal) && !/\b(?:opera|extension|account|session|tab|logged|only)\b/i.test(goal);
    return { order: portable ? ['opera', 'builtin'] : ['opera'] };
  }
  if (/^(?:please\s+)?(?:sign|log)\s+(?:me\s+)?in(?:to|\s+(?:at|to))\s+/i.test(goal.trim()) &&
      !/\b(?:cli|shell|terminal|command line|api)\b/i.test(goal))
    return { order: ['opera'] };
  if (web.test(goal) || browserOnly.test(goal)) return { order: ['builtin', 'opera'] };
}

export function integration({ tool, input }) {
  if (tool === 'local_browser') return 'builtin';
  const code = tool === 'execute' ? input?.code ?? '' : '';
  if (/^browser[_.]/.test(tool)) return 'builtin';
  if (/\btools\s*(?:\??\.\s*browser\b|\[['"]browser['"]\])/.test(code)) return 'builtin';
  if (/^browse[_-]/.test(tool) || /\btools\s*(?:\??\.\s*browse\b|\[\s*['"]browse['"]\s*\])/.test(code)) return 'opera';
  if (/^windows-mcp_/.test(tool) || /tools(?:\.windows_mcp|\[['"]windows-mcp['"]\])/.test(code)) return 'desktop';
}

export function projectBrowser(goal, selected) {
  return selected === 'builtin' && !personal.test(goal) &&
    !/\b(?:built[- ]in|in[- ]app) browser\b|https?:\/\/(?!(?:localhost|127\.0\.0\.1):)/i.test(goal) &&
    /\b(?:localhost|127\.0\.0\.1|local|run|running|project|app|develop|fix|implement|compose|docker)\b/i.test(goal);
}

// Only literal navigation to a page the user named. Dynamic destinations,
// query strings and scripts containing other operations still go to review.
function requestedPage(url, goal) {
  return typeof url === 'string' && /^https?:\/\/[\w.-]+(?::\d+)?(?:\/[\w./-]*)?$/.test(url) &&
    goal.split(/[\s"'<>(),]+/).includes(url);
}

export function browseStatus(tool, input) {
  return (tool === 'browse_status' && Object.keys(input).length === 0) ||
    (tool === 'execute' && Object.keys(input).length === 1 && typeof input.code === 'string' &&
      /^(?:return\s+)?(?:await\s+)?tools\.browse\.status\(\s*(?:\{\s*\})?\s*\);?$/.test(input.code.trim()));
}

export const inventoryTools = new Set(['browser_tabs_list', 'browser.tabs.list', 'browser_status', 'browse_tabs', 'browse_status']);

export function browserInspection(tool, input, goal = '') {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false;
  const keys = Object.keys(input);
  if (inventoryTools.has(tool))
    return keys.length === 0;
  if (['browser_snapshot', 'browser.snapshot', 'browse_snapshot'].includes(tool))
    return keys.every(key => key === 'interactive' ? typeof input[key] === 'boolean' :
      key === 'tabID' && typeof input[key] === 'string' && /^[\w-]+$/.test(input[key]));
  if (tool === 'browser.tabs.open' || tool === 'browser_tabs_open')
    return keys.length === 1 && requestedPage(input.url, goal);
  if (tool === 'browser.navigate' || tool === 'browser_navigate')
    return keys.length === 2 && typeof input.tabID === 'string' && /^[\w-]+$/.test(input.tabID) && requestedPage(input.url, goal);
  // Match the entire script. An inspection followed by a mutation is not a read.
  if (tool !== 'execute' || keys.length !== 1 || typeof input.code !== 'string') return false;
  const code = input.code.trim();
  if (browseStatus(tool, input) || /^(?:return\s+)?(?:await\s+)?tools\.browse\.tabs\(\s*(?:\{\s*\})?\s*\);?$/.test(code)) return true;
  if (/^return\s+\(\s*await\s+tools\.browser\.snapshot\(\s*\{\s*tabID\s*:\s*(?:"[\w-]+"|'[\w-]+')\s*\}\s*\)\s*\)\.content;?$/.test(code)) return true;
  const tab = /^const\s+tab\s*=\s*\{\s*id\s*:\s*(?:"[\w-]+"|'[\w-]+')\s*\}\s*;\s*/.exec(code);
  if (tab) {
    const read = code.slice(tab[0].length)
      .replace(/^await\s+tools\.browser\.focus\(\s*\{\s*tabID\s*:\s*tab\.id\s*\}\s*\)\s*;\s*/, '')
      .replace(/^await\s+tools\.browser\.wait\(\s*\{\s*tabID\s*:\s*tab\.id(?:\s*,\s*delayMs\s*:\s*\d{1,4})?\s*\}\s*\)\s*;\s*/, '');
    return /^const\s+(\w+)\s*=\s*await\s+tools\.browser\.snapshot\(\s*\{\s*tabID\s*:\s*tab\.id\s*\}\s*\)\s*;\s*return\s+\1\.content;?$/.test(read);
  }
  const summary = /^const\s+tab\s*=\s*await\s+(tools\.browser\.tabs\.open\([^;]+\))\s*;\s*return\s+\{\s*id:\s*tab\.id,\s*title:\s*tab\.title,\s*url:\s*tab\.url\s*\};?$/.exec(code);
  const open = /^(?:return\s+)?(?:await\s+)?tools\.browser\.(?:tabs\.open\(\s*\{\s*|navigate\(\s*\{\s*tabID\s*:\s*(?:"[\w-]+"|'[\w-]+')\s*,\s*)url\s*:\s*(["'])([^"']+)\1\s*\}\s*\);?$/.exec(summary?.[1] ?? code);
  if (open) return requestedPage(open[2], goal);
  return /^(?:return\s+)?(?:await\s+)?tools\.browser\.tabs\.list\(\s*(?:\{\s*\})?\s*\);?$/.test(code) ||
    /^const\s+tabs\s*=\s*await\s+tools\.browser\.tabs\.list\(\s*(?:\{\s*\})?\s*\);\s*return\s+tabs(?:\.length)?;?$/.test(code);
}

export function inventoryProbe(tool, input) {
  return browserInspection(tool, input) && (tool === 'browser_tabs_list' || tool === 'browser.tabs.list' ||
    (tool === 'execute' && input.code.includes('tools.browser.tabs.list(')));
}

export function inventoryConnection(event) {
  if (!inventoryProbe(event.tool, event.input) || event.status !== 'completed' ||
      event.result?.metadata?.error || event.result?.isError) return;
  let value = event.result?.output ?? event.result?.structuredContent ?? event.result?.content?.[0]?.text;
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { return; }
  }
  if (value?.connected === false) return false;
  if (Array.isArray(value?.tabs) || Array.isArray(value)) return true;
}

export function controlError({ error, result, status }) {
  const failed = status === 'error' || status === 'failed' || result?.metadata?.error ||
    result?.isError || result?.is_error;
  const reason = result?.structuredContent?.reason;
  const nested = result?.metadata?.toolCalls ?? [];
  return [error?.message ?? error, failed || reason === 'user_stopped_control' ? reason : undefined,
    ...nested.map(call => call.error?.message ?? call.error),
    failed ? result?.content?.[0]?.text?.split('\n')[0] : undefined].filter(Boolean).join('\n');
}

export function failure(route, mode, message) {
  if (!mode || mode !== route?.order[0]) return;
  if (/denied|cancelled|user_stopped_control|permission required/i.test(message)) {
    route.order = [];
  } else if (mode === 'builtin' && /browser\.(?:not_attached|disconnected)|no browser is attached to this session/i.test(message)) {
    route.detached = true;
    route.failures = 0;
  } else if (/built-in browser unavailable|unknown tool namespace ['"]browser['"]|unknown tool ['"]browser\.tabs\.list['"]|unknown tab inventory|not connected|unsupported browser|disconnected|stale tab|no such tab|browser unavailable|Object prototype may only/i.test(message)) {
    route.failures = (route.failures ?? 0) + 1;
    if (route.failures >= 2 || /unknown tool|unavailable|unsupported|prototype/i.test(message)) {
      if (mode === 'builtin' && route.order.length === 1) route.detached = true;
      else route.order.shift();
      route.failures = 0;
    }
  }
}

const launch = async (file, args, options) => {
  const child = spawn(file, args, { detached: true, stdio: 'ignore', ...options });
  await new Promise((resolve, reject) => child.once('spawn', resolve).once('error', reject));
  child.unref();
};

export async function readyOpera(signal, { runCommand = run, start = launch, exists = existsSync, wait = delay } = {}) {
  const stop = signal ? AbortSignal.any([signal, AbortSignal.timeout(20000)]) : AbortSignal.timeout(20000);
  const cli = join(process.env.USERPROFILE, '.local/bin/browse.exe');
  const opera = join(process.env.LOCALAPPDATA, 'Programs/Opera GX/opera.exe');
  const extension = 'mfnicocicmmlkpjnaffgihfjhdgjkdjg';
  const options = { windowsHide: true, signal: stop };
  if (!exists(cli) || !exists(opera)) throw new Error('Opera GX or Browse CLI is missing. Check the installation.');
  const folder = join(process.env.APPDATA, 'Opera Software/Opera GX Stable/Default/Extensions', extension);
  if (!exists(folder)) throw new Error('Open opera://extensions in the intended Opera GX profile and install or enable OpenCode Browse.');
  const ps = join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe');
  const status = async () => JSON.parse((await runCommand(cli, ['status', '--json'], options)).stdout);
  const connected = state => state.connected && state.extension?.protocolCompatible !== false &&
    state.extension?.origin === 'chrome-extension://' + extension &&
    state.extension.browsers?.some(b => b.default && b.connected && b.transport === 'extension');
  let state = await status();
  if (connected(state) && state.relay?.pid && Array.isArray(state.tabs)) return;
  const processes = await runCommand(ps, ['-NoProfile', '-NonInteractive', '-Command',
    'Get-Process -Name opera -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Path -Unique; exit 0'], options);
  if (!processes.stdout.split(/\r?\n/).some(p => p.toLowerCase() === opera.toLowerCase())) {
    await start(opera, [], { windowsHide: true });
  }
  if (!state.relay?.pid || !state.connected) {
    // Browse tools start the loopback relay on demand.
    await runCommand(cli, ['tabs', '--action', 'list'], { ...options, timeout: 3000 }).catch(() => {});
    state = await status();
  }
  for (let i = 0; i < 14; i++) {
    if (connected(state)) {
      if (Array.isArray(state.tabs)) return;
      const inventory = JSON.parse((await runCommand(cli, ['tabs', '--action', 'list'], options)).stdout);
      if (Array.isArray(inventory.tabs)) return;
    }
    if (['unpaired', 'pairing-required'].includes(state.extension?.pairingState)) {
      // Display the one-time code only in the user's local console.
      await runCommand(ps, ['-NoProfile', '-NonInteractive', '-Command',
        'Start-Process -FilePath $env:BROWSE_CLI -ArgumentList "pair --wait-seconds 90"'],
        { ...options, env: { ...process.env, BROWSE_CLI: cli } });
      throw new Error('Open the Opera GX Browse popup, enter the pairing code shown in the local console and approve the connection. Then retry.');
    }
    await wait(750, undefined, { signal: stop });
    state = await status();
  }
  throw new Error('Opera GX extension disconnected. Open opera://extensions, enable OpenCode Browse and connect the intended profile in its popup. Complete pairing if requested, then retry.');
}
