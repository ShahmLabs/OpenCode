/**
 * Summary: Handle authenticated session requests and masked placeholders.
 * Description: Read the configured session bindings and identify masked placeholders in tool inputs before dispatch.
 * Name: session-auth.js
 * Component: OpenCode
 * Maintainer: HomeLab
 * Execution: Imported module
 * Trigger: autoclassifier plugin hooks
 * Parameters: sessionTool(bindings) defaults to OPENCODE_SESSION_CLIENTS. placeholder(tool, input) requires the tool name and input object.
 * Dependencies: OpenCode and the local JavaScript runtime
 * Permissions: Current user with access to the managed workspace
 * Inputs: Session tool request and operation context
 * Outputs: Session result or a masked placeholder
 * Logging: Caller diagnostics and errors
 * ExitCodes: Module errors propagate to the host
 * SideEffects: May launch a local provider process.
 * Recovery: Recheck the provider session without logging credentials.
 * Example: placeholder('read', { path: 'README.md' })
 */
import { spawn } from 'node:child_process';
import { operation } from './recovery.js';
import { isAbsolute } from 'node:path';

export const masked = /\[(?:REDACTED|MASKED)\]/i;

// Only the operator supplies bindings. The client owns the destination, credentials,
// refresh and authenticated probe. Neither its output nor its errors enter tool history.
export function sessionTool(bindings = process.env.OPENCODE_SESSION_CLIENTS) {
  if (!bindings) return;
  let clients;
  try { clients = JSON.parse(bindings); } catch { return; }
  const names = Object.keys(clients ?? {}).filter(name => {
    const spec = clients[name];
    return /^[\w.-]+$/.test(name) && Array.isArray(spec) && spec.every(s => typeof s === 'string' && !masked.test(s)) &&
      spec.length && isAbsolute(spec[0]);
  });
  if (!names.length) return;
  return {
    name: 'authorized_session', options: { codemode: false },
    description: 'Verify or establish the requested session using its configured client. Use the matching binding once before manual sign-in. Only verified proves authentication.',
    input: { type: 'object', additionalProperties: false, required: ['binding'],
      properties: { binding: { type: 'string', enum: names } } },
    async execute({ binding }) {
      if (!names.includes(binding)) throw Error('Unknown session binding');
      const [file, ...args] = clients[binding];
      const code = await new Promise(resolve => {
        const child = spawn(file, args, { cwd: process.env.USERPROFILE, windowsHide: true,
          stdio: 'ignore', timeout: 30000 });
        child.once('error', () => resolve(null));
        child.once('exit', resolve);
      });
      const status = ({ 0: 'verified', 10: 'missing', 11: 'expired', 12: 'interaction_required' })[code] ?? 'unavailable';
      return { isError: status !== 'verified', content: [{ type: 'text', text: 'Session ' + binding + ' ' + status }] };
    },
  };
}

export function placeholder(tool, input) {
  if (tool === 'local_browser' && Array.isArray(input.steps))
    return input.steps.some(s => s?.action === 'fill' && masked.test(s.value));
  if (tool === 'shell') return masked.test(input.command) && !/^\s*(?:echo|Write-Output|rg|grep)\s+[^;&|\r\n`$]*$/i.test(input.command);
  if (tool === 'execute') return masked.test(input.code);
  if (/^(?:read|grep|glob|skill|question|todowrite|edit|write|apply_patch)$/.test(tool)) return false;
  return masked.test(JSON.stringify(input));
}

export function attemptKey(tool, input, mask) {
  if (tool === 'authorized_session' || mask) return operation({ tool, input });
  if (tool === 'shell' && /^\s*[\w.-]+(?:\s+auth)?\s+(?:login|signin|sign-in|authenticate)(?:\s|$)/i.test(input.command) ||
      /(?:^|[_.-])(?:login|signin|authenticate)$/i.test(tool))
    return operation({ tool, input });
}
