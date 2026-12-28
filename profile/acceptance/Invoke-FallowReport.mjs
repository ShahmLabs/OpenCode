/**
 * Run Fallow against the selected project and collect analysis results.
 *
 * Name: Invoke-FallowReport.mjs
 * Component: OpenCode Acceptance
 * Maintainer: HomeLab
 * Execution: Manual
 * Trigger: Developer or acceptance runner
 * Dependencies: Node.js and the OpenCode workspace
 * Permissions: Local evaluator account
 * Inputs: Invoke FallowReport configuration and local workspace
 * Outputs: Invoke FallowReport results
 * Logging: Caller output and diagnostics
 * ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
 * SideEffects: Runs the local check and may create evidence in the evaluation workspace.
 * Recovery: Preserve the failing output and repeat with the same inputs.
 */
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const workspace = process.env.OPENCODE_ACCEPTANCE_WORKSPACE;
if (!workspace || process.cwd().toLowerCase() !== workspace.toLowerCase()) {
  throw new Error('Fallow must start in the assigned acceptance workspace.');
}

const fallow = join(process.env.LOCALAPPDATA, 'OpenCode-Local27B', 'node_modules',
  '@fallow-cli', 'win32-x64-msvc', 'fallow.exe');
const result = spawnSync(fallow, ['--format', 'json', '--quiet'], {
  cwd: workspace,
  encoding: 'utf8',
  timeout: 30_000,
  maxBuffer: 8 * 1024 * 1024,
  windowsHide: true,
});
if (result.error) throw result.error;

let report;
try {
  report = JSON.parse(result.stdout);
} catch {
  console.log(JSON.stringify({ exitCode: result.status, diagnostics: result.stderr,
    error: 'Fallow did not write a valid JSON report.' }));
  process.exitCode = result.status || 1;
}

if (report !== undefined) {
  console.log(JSON.stringify({ exitCode: result.status, report, diagnostics: result.stderr }));
  process.exitCode = result.status ?? 1;
}
