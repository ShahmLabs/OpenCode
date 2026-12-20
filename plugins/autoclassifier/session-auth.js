import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

// Only the service's own client handles its credentials. Never pass a model
// command, workspace configuration or a model-selected host to this check.
export async function checkSession(command, goal, signal, execute = run) {
  if (!/\b(?:log ?in|sign ?in|authenticate|auth|setup|set up)\b/i.test(goal) ||
      /\b(?:don't|do not|never|without|offline)\b/i.test(goal)) return;
  const github = /^\s*gh(?:\.exe)?\s+auth\s+login\b/i.test(command) && /\bgithub\b/i.test(goal);
  const npm = /^\s*npm(?:\.cmd)?\s+login\b/i.test(command) && /\bnpm\b/i.test(goal);
  if ((!github && !npm) || /[;&|<>\r\n]|\x60|--(?:registry|hostname|scope)|\s-h\b|:\/\//i.test(command) ||
      /:\/\//.test(goal) || /\b(?:enterprise|private registry|switch accounts?)\b/i.test(goal)) return;
  const env = process.env;
  if (github && env.GH_HOST && env.GH_HOST.toLowerCase() !== 'github.com') return;
  const client = github ? 'GitHub CLI (github.com)' : 'npm (configured registry)';
  const exe = github ? join(env.ProgramFiles, 'GitHub CLI', 'gh.exe') : join(env.ProgramFiles, 'nodejs', 'node.exe');
  const args = github ? ['auth', 'status', '--active', '--hostname', 'github.com'] :
    [join(env.ProgramFiles, 'nodejs', 'node_modules', 'npm', 'bin', 'npm-cli.js'), 'whoami',
      '--no-update-notifier', '--fetch-retries=0', '--logs-max=0', '--loglevel=error'];
  try {
    await execute(exe, args, { cwd: env.USERPROFILE, windowsHide: true, timeout: 10000, signal,
      env: { ...env, GH_PROMPT_DISABLED: '1', GH_DEBUG: '', GH_NO_UPDATE_NOTIFIER: '1' } });
    return { client, status: 'active' };
  } catch (error) {
    signal?.throwIfAborted();
    // A timeout, service error or missing client is not an authentication failure.
    const missing = /not logged into|not logged in|ENEEDAUTH|E401\b|token .* is invalid/i.test(error.stderr ?? '');
    return { client, status: missing ? 'missing' : 'unknown' };
  }
}
