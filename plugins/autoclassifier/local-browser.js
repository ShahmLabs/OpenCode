/**
 * Summary: Locate and load browser automation dependencies.
 * Description: Plugin import uses local browser runtime to produce browser runtime bindings.
 * Name: local-browser.js
 * Component: OpenCode
 * Maintainer: HomeLab
 * Execution: Imported module
 * Trigger: Plugin import
 * Parameters: No required CLI parameters
 * Dependencies: Node.js
 * Permissions: Current user with access to the managed profile
 * Inputs: Local browser runtime
 * Outputs: Browser runtime bindings
 * Logging: Caller diagnostics and errors
 * ExitCodes: Module errors propagate to the host
 * SideEffects: Browser runtime bindings
 * Recovery: Check the local browser installation.
 * Example: Load through the OpenCode plugin configuration
 */
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const runtime = join('D:/AI/OpenCode/Runtime/tools/local-browser/node_modules/playwright-core');
export function available(directory) {
  return directory && existsSync(runtime) &&
    ['compose.yaml', 'compose.yml', 'docker-compose.yml', 'docker-compose.yaml'].some(file => existsSync(join(directory, file)));
}

export function projectPort(ports, port) {
  return ports.split(/,\s*|\r?\n/).some(entry => {
    const range = /^127\.0\.0\.1:(\d+)(?:-(\d+))?->\d+(?:-\d+)?\/tcp$/.exec(entry);
    return range && Number(port) >= Number(range[1]) && Number(port) <= Number(range[2] ?? range[1]);
  });
}

export function localBrowser(directory) {
  return {
    name: 'local_browser', options: { codemode: false },
    description: 'Test the running loopback Compose app. Each call opens a NEW Chromium session. Put the entire interaction in one steps array. Click uses exact visible button text, fill types into the first textbox, expect waits for exact visible text. Assert before and after reload. Empty steps inspect controls. Use disposable data. Responses show step, method, resource type and HTTP status.',
    input: { type: 'object', additionalProperties: false, required: ['url', 'steps'], properties: {
      url: { type: 'string' }, steps: { type: 'array', maxItems: 16, items: {
        type: 'object', additionalProperties: false, required: ['action'], properties: {
          action: { type: 'string', enum: ['click', 'fill', 'expect', 'reload'] },
          value: { type: 'string', maxLength: 180, description: 'Exact button label or test text. Omit for reload.' },
        },
      } },
    } },
    execute: async input => {
      const result = await new Promise((resolve, reject) => {
        const child = execFile(join(process.env.ProgramFiles, 'nodejs/node.exe'),
          [fileURLToPath(new URL('./run-browser.mjs', import.meta.url))],
          { cwd: directory, windowsHide: true, timeout: 45000 }, (error, stdout) => {
            if (error) return reject(new Error('Local Chromium runner unavailable or timed out.'));
            resolve(stdout);
          });
        child.stdin.end(JSON.stringify(input));
      });
      const report = JSON.parse(result);
      if (!report.ok) throw new Error(result);
      return { content: [{ type: 'text', text: result }] };
    },
  };
}
