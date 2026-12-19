import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const run = promisify(execFile);
const personal = /\b(?:opera(?: gx)?|my (?:current |existing |open |logged[- ]in )?(?:browser|tab|website|account|session)|browse extension|logged[- ]in (?:account|session))\b/i;
const web = /\b(?:browse|browser|website|webpage|research|documentation|web search|online|https?:\/\/)/i;

export function route(goal) {
  if (/\b(?:windows[ -]mcp|native windows app)\b/i.test(goal)) return { order: ['desktop'] };
  if (/\b(?:built[- ]in|in[- ]app) browser\b/i.test(goal)) return { order: ['builtin'] };
  if (personal.test(goal)) {
    const portable = /https?:\/\//i.test(goal) && !/\b(?:opera|extension|account|session|tab|logged|only)\b/i.test(goal);
    return { order: portable ? ['opera', 'builtin', 'desktop'] : ['opera'] };
  }
  if (web.test(goal)) return { order: ['builtin', 'opera', 'desktop'] };
}

export function integration({ tool, input }) {
  const code = tool === 'execute' ? input?.code ?? '' : '';
  if (/\btools\s*(?:\??\.\s*browser\b|\[['"]browser['"]\])/.test(code)) return 'builtin';
  if (/^browse[_-]/.test(tool) || /\btools\.browse\b/.test(code)) return 'opera';
  if (/^windows-mcp_/.test(tool) || /tools(?:\.windows_mcp|\[['"]windows-mcp['"]\])/.test(code)) return 'desktop';
}

export function failure(route, mode, message) {
  if (!mode || mode !== route?.order[0]) return;
  if (/denied|cancelled|user_stopped_control|permission required/i.test(message)) {
    route.order = [];
  } else if (/built-in browser unavailable|unknown tool (?:namespace )?['"]browser\.|unknown tab inventory|not connected|unsupported browser|disconnected|stale tab|no such tab|browser unavailable|Object prototype may only/i.test(message)) {
    route.failures = (route.failures ?? 0) + 1;
    if (route.failures >= 2 || /unknown tool|unavailable|unsupported|prototype/i.test(message)) {
      route.order.shift();
      route.failures = 0;
    }
  }
}

export async function readyOpera(signal) {
  const stop = signal ? AbortSignal.any([signal, AbortSignal.timeout(20000)]) : AbortSignal.timeout(20000);
  const cli = join(process.env.USERPROFILE, '.local/bin/browse.exe');
  const opera = join(process.env.LOCALAPPDATA, 'Programs/Opera GX/opera.exe');
  const extension = 'mfnicocicmmlkpjnaffgihfjhdgjkdjg';
  const options = { windowsHide: true, signal: stop };
  if (!existsSync(cli) || !existsSync(opera)) throw new Error('Opera GX or Browse CLI is missing. Check the installation.');
  const processes = await run(join(process.env.SystemRoot, 'System32/tasklist.exe'),
    ['/FI', 'IMAGENAME eq opera.exe', '/FO', 'CSV', '/NH'], options);
  if (!/^"opera\.exe"/im.test(processes.stdout)) {
    const child = spawn(opera, [], { detached: true, stdio: 'ignore', windowsHide: true });
    await new Promise((resolve, reject) => child.once('spawn', resolve).once('error', reject));
    child.unref();
  }
  const status = async () => JSON.parse((await run(cli, ['status', '--json'], options)).stdout);
  let state = await status();
  if (!state.relay?.pid) {
    // Browse tools start the loopback relay on demand.
    await run(cli, ['tabs', 'list'], { ...options, timeout: 3000 }).catch(() => {});
  }
  for (let i = 0; i < 14; i++) {
    if (state.connected && state.extension?.protocolCompatible !== false &&
        state.extension?.origin === 'chrome-extension://' + extension &&
        state.extension.browsers?.some(b => b.default && b.connected && b.transport === 'extension')) {
      const inventory = JSON.parse((await run(cli, ['tabs', 'list'], options)).stdout);
      if (Array.isArray(inventory.tabs)) return;
    }
    await delay(750, undefined, { signal: stop });
    state = await status();
  }
  throw new Error('Opera GX extension disconnected. Open opera://extensions, enable OpenCode Browse and connect the intended profile in its popup. Complete pairing if requested, then retry.');
}
