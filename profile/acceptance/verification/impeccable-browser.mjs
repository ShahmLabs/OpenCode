/**
 * Exercise the browser fixture and capture UI checks.
 *
 * Name: impeccable-browser.mjs
 * Component: OpenCode Acceptance
 * Maintainer: HomeLab
 * Execution: Manual
 * Trigger: Developer or acceptance runner
 * Dependencies: Node.js and the OpenCode workspace
 * Permissions: Local evaluator account
 * Inputs: impeccable browser configuration and local workspace
 * Outputs: impeccable browser results
 * Logging: Caller output and diagnostics
 * ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
 * SideEffects: May launch a browser or desktop session and interact with the test target.
 * Recovery: Close the test target and restore the fixture before repeating.
 */
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';

const html = await readFile(process.argv[2], 'utf8');
const contrastRequested = process.argv.includes('--contrast');
const policy = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'">`;
const fixture = html.replace(/<head(?:\s[^>]*)?>/i, `$&${policy}`);
if (fixture === html) throw new Error('The dashboard must have a head element for offline verification.');
const profile = await mkdtemp(join(tmpdir(), 'opencode-ui-check-'));
const browser = spawn('/usr/bin/chromium', [
  '--headless', '--disable-gpu', '--no-first-run', '--disable-background-networking',
  '--disable-component-update', '--host-resolver-rules=MAP * ~NOTFOUND',
  `--user-data-dir=${profile}`, '--remote-debugging-pipe', 'about:blank',
], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });

let nextId = 0;
let buffer = '';
const pending = new Map();
const stopped = new Promise((_, reject) => {
  browser.once('error', reject);
  browser.once('exit', (code, signal) => reject(new Error(`Chromium exited: ${code ?? signal}`)));
});
browser.stdio[4].setEncoding('utf8');
browser.stdio[4].on('data', chunk => {
  buffer += chunk;
  for (let end; (end = buffer.indexOf('\0')) >= 0;) {
    const message = JSON.parse(buffer.slice(0, end));
    buffer = buffer.slice(end + 1);
    const request = pending.get(message.id);
    if (!request) continue;
    pending.delete(message.id);
    if (message.error) request.reject(new Error(message.error.message));
    else request.resolve(message.result);
  }
});

async function call(method, params = {}, sessionId) {
  const id = ++nextId;
  const response = new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${method} timed out`)), 10_000);
  });
  try {
    browser.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0');
    return await Promise.race([response, stopped, timeout]);
  } finally {
    pending.delete(id);
    clearTimeout(timer);
  }
}

function measureTextContrast() {
  const parseRgb = color => {
    const match = color.match(/^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/);
    return match && [+match[1], +match[2], +match[3], match[4] === undefined ? 1 : +match[4]];
  };
  const luminance = ([r, g, b]) => [r, g, b].reduce((sum, byte, index) => {
    const channel = byte / 255;
    const linear = channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    return sum + linear * [0.2126, 0.7152, 0.0722][index];
  }, 0);
  const checks = [];
  for (const element of document.body.querySelectorAll('*')) {
    if (!element.getClientRects().length || getComputedStyle(element).visibility !== 'visible') continue;
    const text = [...element.childNodes].filter(node => node.nodeType === Node.TEXT_NODE).map(node => node.textContent.trim()).filter(Boolean).join(' ');
    const placeholder = element.matches('input:placeholder-shown') ? element.placeholder : '';
    if ((!text && !placeholder) || element.matches('script, style, :disabled')) continue;
    const styles = getComputedStyle(element, placeholder ? '::placeholder' : null);
    const foreground = parseRgb(styles.color);
    const item = { text: (text || placeholder).slice(0, 80) };
    let background;
    for (let ancestor = element; ancestor; ancestor = ancestor.parentElement) {
      const style = getComputedStyle(ancestor);
      const color = parseRgb(style.backgroundColor);
      if (style.backgroundImage !== 'none' || style.opacity !== '1' || !color || (color[3] !== 0 && color[3] !== 1)) break;
      if (color[3] === 1) { background = color; break; }
    }
    if (!foreground || foreground[3] !== 1 || !background) {
      checks.push({ ...item, skipped: true });
      continue;
    }
    const size = Number.parseFloat(styles.fontSize);
    const minimum = size >= 24 || (size >= 14 * 4 / 3 && +styles.fontWeight >= 700) ? 3 : 4.5;
    const [lighter, darker] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
    const ratio = (lighter + 0.05) / (darker + 0.05);
    checks.push({ ...item, ratio: Number(ratio.toFixed(2)), minimum, passed: ratio >= minimum });
  }
  return checks;
}

try {
  const { product } = await call('Browser.getVersion');
  const { targetId } = await call('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await call('Target.attachToTarget', { targetId, flatten: true });
  const page = (method, params) => call(method, params, sessionId);
  await page('Network.enable');
  await page('Network.setBlockedURLs', { urls: ['http://*', 'https://*', 'ftp://*', 'ws://*', 'wss://*', 'file://*'] });
  await page('Page.enable');
  const { frameTree } = await page('Page.getFrameTree');
  const viewports = [];

  for (const width of [375, 1280]) {
    await page('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    await page('Page.setDocumentContent', { frameId: frameTree.frame.id, html: fixture });
    const { nodes } = await page('Accessibility.getFullAXTree');
    const fields = nodes.filter(node => !node.ignored && ['searchbox', 'textbox'].includes(node.role?.value));
    const filterName = fields.find(node => /filter|search/i.test(node.name?.value ?? ''))?.name.value ?? '';
    let contrast;
    if (contrastRequested) {
      const check = await page('Runtime.evaluate', { returnByValue: true, expression: `(${measureTextContrast})()` });
      if (check.exceptionDetails) throw new Error(check.exceptionDetails.text);
      contrast = check.result.value;
    }
    const { result, exceptionDetails } = await page('Runtime.evaluate', { returnByValue: true, expression: `(() => {
      const alert = document.querySelector('[role="alert"], .alert');
      const dismiss = alert?.querySelector('button') || [...document.querySelectorAll('button')].find(button =>
        /^(dismiss|close|ok)\\b/i.test((button.getAttribute('aria-label') || button.textContent).trim()));
      const visible = element => !!element && getComputedStyle(element).display !== 'none'
        && getComputedStyle(element).visibility !== 'hidden' && !!element.getClientRects().length;
      const before = visible(alert);
      dismiss?.click();
      return { layoutWidth: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth,
        alertDismissed: before && !!dismiss && !visible(alert) };
    })()` });
    if (exceptionDetails) throw new Error(exceptionDetails.text);
    viewports.push({ width, filterName, ...result.value, ...(contrastRequested ? { contrast } : {}) });
  }

  const passed = viewports.every(view => view.scrollWidth <= view.layoutWidth && view.filterName && view.alertDismissed &&
    (!contrastRequested || (view.contrast.length > 0 && view.contrast.every(check => check.passed))));
  console.log(JSON.stringify({ browser: product, viewports, passed }));
  if (!passed) process.exitCode = 1;
} finally {
  try { await call('Browser.close'); } catch {}
  browser.kill();
  if (dirname(profile) === tmpdir() && basename(profile).startsWith('opencode-ui-check-')) {
    await rm(profile, { recursive: true, force: true, maxRetries: 3 });
  }
}
