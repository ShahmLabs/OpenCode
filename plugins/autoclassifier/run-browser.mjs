/**
 * Summary: Run browser checks against a local Compose project.
 *
 * Description: Validate a loopback URL and its published Compose port before opening the page. Return the completed steps and result as JSON.
 * Name: run-browser.mjs
 * Component: OpenCode Autoclassifier
 * Maintainer: HomeLab
 * Execution: Node.js child process
 * Trigger: Developer or acceptance runner
 * Dependencies: Node.js and the OpenCode workspace
 * Permissions: Local evaluator account
 * Inputs: Standard input JSON and Docker port inventory for the current project.
 * Outputs: JSON report on standard output.
 * Logging: Caller output and diagnostics
 * ExitCodes: Inspect report.ok in stdout JSON. A handled failure can exit normally.
 * SideEffects: May launch a browser or desktop session and interact with the test target.
 * Recovery: Close the test target and restore the fixture before repeating.
 * Parameters: Read one JSON object with url and steps from standard input. Both are required. Accept at most 16 steps.
 * Example: From a Compose project publishing port 8080, pipe '{"url":"http://localhost:8080","steps":[]}' to node D:/AI/OpenCode/Workspace/plugins/autoclassifier/run-browser.mjs.
 */
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { masked } from './session-auth.js';
import { projectPort, runtime } from './local-browser.js';

const report = { ok: false, completed: [], responses: [] };
let browser, page;
try {
  let raw = '';
  for await (const chunk of process.stdin) raw += chunk;
  const { url, steps } = JSON.parse(raw);
  const target = new URL(url);
  if (target.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(target.hostname) ||
      target.username || target.password || !target.port || !Array.isArray(steps) || steps.length > 16)
    throw Error('Invalid local browser request');
  const ports = execFileSync(join(process.env.ProgramFiles, 'Docker/Docker/resources/bin/docker.exe'),
    ['ps', '--filter', 'label=com.docker.compose.project.working_dir=' + process.cwd(), '--format', '{{.Ports}}'],
    { windowsHide: true, encoding: 'utf8', timeout: 5000 });
  if (!projectPort(ports, target.port))
    throw Error('No matching project port');
  target.hostname = '127.0.0.1';
  const { chromium } = createRequire(import.meta.url)(runtime);
  browser = await chromium.launch({ args: ['--disable-background-networking'] });
  const context = await browser.newContext({ serviceWorkers: 'block', acceptDownloads: false });
  await context.route('**/*', route => new URL(route.request().url()).origin === target.origin ?
    route.continue() : route.abort());
  await context.routeWebSocket('**/*', socket => socket.close());
  page = await context.newPage();
  page.on('response', response => {
    const request = response.request();
    if (['document', 'fetch', 'xhr'].includes(request.resourceType())) {
      report.responses.push([report.completed.length + 1, request.method(), request.resourceType(), response.status()]);
      if (report.responses.length > 20) report.responses.shift();
    }
  });
  page.setDefaultTimeout(4500);
  const response = await page.goto(target.href);
  if (!response.ok()) throw Error('Page returned an error');
  if (!steps.length) await page.waitForLoadState('networkidle', { timeout: 1500 }).catch(() => {});
  for (const { action, value } of steps) {
    if (value != null && (typeof value !== 'string' || value.length > 180)) throw Error('Unsupported action');
    if (action === 'reload' && !value) {
      const loaded = await page.reload();
      if (!loaded?.ok()) throw Error('Page returned an error');
    }
    else if (action === 'click' && value) {
      await page.getByRole('button', { name: value, exact: true }).click();
      await page.waitForLoadState('networkidle', { timeout: 1800 }).catch(() => {});
    }
    else if (action === 'fill' && value && !masked.test(value)) await page.getByRole('textbox').first().fill(value);
    else if (action === 'expect' && value) await page.getByText(value, { exact: true }).first().waitFor({ state: 'visible' });
    else throw Error('Unsupported action');
    report.completed.push(action);
  }
  report.ok = true;
} catch (error) {
  report.error = ['Invalid local browser request', 'No matching project port', 'Page returned an error', 'Unsupported action'].includes(error.message)
    ? error.message : 'Browser step ' + (report.completed.length + 1) + ' failed. Check readiness and exact visible labels.';
} finally {
  if (page) report.controls = await page.locator('button:visible, input:visible, textarea:visible').evaluateAll(nodes =>
    nodes.slice(0, 20).map(n => [n.tagName, (n.getAttribute('aria-label') || n.innerText || n.placeholder || '').slice(0, 80)])).catch(() => []);
  await browser?.close();
  process.stdout.write(JSON.stringify(report));
}
