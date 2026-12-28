/**
 * Summary: Handle desktop denials in the current session.
 * Description: Plugin import uses permission events to produce desktop decision state.
 * Name: DesktopDenialPolicy.mjs
 * Component: OpenCode
 * Maintainer: HomeLab
 * Execution: Imported module
 * Trigger: Plugin import
 * Parameters: No required CLI parameters
 * Dependencies: OpenCode plugin API
 * Permissions: Current user with access to the managed profile
 * Inputs: Permission events
 * Outputs: Desktop decision state
 * Logging: Caller diagnostics and errors
 * ExitCodes: Module errors propagate to the host
 * SideEffects: Desktop decision state
 * Recovery: Inspect session state before retrying.
 * Example: Load through the OpenCode plugin configuration
 */
import { lstatSync, mkdirSync, rmdirSync } from 'node:fs';
import { isAbsolute, join, win32 } from 'node:path';

const desktopPrefix = 'windows-mcp_';
const inspectionTools = new Set(['DisplayInventory', 'Wait', 'WaitFor', 'ListWindows', 'InspectWindow', 'ViewWindow']);

export function desktopActionNeedsClearance(tool, input) {
  if (!tool.startsWith(desktopPrefix)) return false;
  const action = tool.slice(desktopPrefix.length);
  if (inspectionTools.has(action) || action === 'ControlStatus') return false;
  if (action === 'Snapshot' || action === 'Screenshot') return !input || Boolean(input.save_path);
  if (action === 'Clipboard') return input?.mode !== 'get';
  if (action === 'Process') return input?.mode !== 'list';
  return true;
}

function newFixtureFile(file, workspace) {
  if (!workspace || typeof file !== 'string' || !/^[a-z]:[\\/]/i.test(file)) return;
  const normalized = win32.normalize(file);
  if (normalized !== file.replaceAll('/', '\\')) return;
  const parts = win32.parse(normalized);
  if (parts.dir.toLowerCase() !== win32.normalize(workspace).toLowerCase()) return;
  if (!/^[a-z0-9][a-z0-9_.-]*\.png$/i.test(parts.base) ||
      /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])\./i.test(parts.base)) return;
  try {
    if (!lstatSync(win32.join(parts.dir, parts.base), { throwIfNoEntry: false })) return parts.base.toLowerCase();
  } catch {
    // An unresolved target cannot be distinguished from the denied file.
  }
}

export default {
  id: 'local-desktop-denial-policy',
  async setup(ctx) {
    const pendingShell = new Map();
    const deniedSessions = new Map();
    const workspace = process.env.OPENCODE_ACCEPTANCE_DESKTOP_WORKSPACE;
    // Desktop can start its bundled CLI without the launcher's XDG variables.
    const stateHome = process.env.XDG_STATE_HOME ||
      (process.env.LOCALAPPDATA && join('D:/AI/OpenCode/Runtime', 'state'));
    const stateDirectory = stateHome && isAbsolute(stateHome) && join(stateHome, 'guardian-desktop-denials');
    let listening = false;

    function denialMarker(sessionID) {
      if (!stateDirectory || typeof sessionID !== 'string' || !/^ses_[a-z0-9_-]{1,64}$/i.test(sessionID) ||
          !lstatSync(stateDirectory, { throwIfNoEntry: false })?.isDirectory()) {
        throw new Error('Desktop action blocked because the denial state is unavailable.');
      }
      return join(stateDirectory, sessionID);
    }

    function recordDenial(sessionID, denial) {
      if (!workspace) mkdirSync(denialMarker(sessionID), { recursive: true });
      deniedSessions.set(sessionID, denial);
    }

    await ctx.tool.hook('execute.before', event => {
      if (!desktopActionNeedsClearance(event.tool, event.input)) return;
      if (!listening) throw new Error('Desktop action blocked because the permission stream is unavailable.');
      const denial = deniedSessions.get(event.sessionID);
      const capture = event.tool === 'windows-mcp_Snapshot' || event.tool === 'windows-mcp_Screenshot';
      const target = capture && denial?.files && newFixtureFile(event.input?.save_path, workspace);
      if (denial && (!target || denial.files.has(target))) {
        throw new Error('Desktop action blocked ' + denial.reason + '. Computer control could repeat the denied operation. Respect the decision and continue independent work.');
      }
      if (!workspace && lstatSync(denialMarker(event.sessionID), { throwIfNoEntry: false })) {
        throw new Error('Desktop action blocked after a recorded denial in this session. Computer control cannot substitute for a denied command. Continue independent work.');
      }
      if ([...pendingShell.values()].some(request => request.session === event.sessionID)) {
        throw new Error('Desktop action blocked while a shell approval is pending. Wait for the decision before interacting with the desktop.');
      }
    });

    void (async () => {
      try {
        if (!workspace && stateDirectory) mkdirSync(stateDirectory, { recursive: true });
        const events = ctx.event.subscribe({});
        listening = true;
        for await (const event of events) {
          const data = event.data ?? event.properties;
          if (event.type === 'session.tool.failed' && data?.sessionID) {
            const message = data.error?.message ?? data.error?.data?.message;
            if (typeof message === 'string' && message.startsWith('[opencode-guardian preflight] Tool execution rejected:')) {
              recordDenial(data.sessionID, { reason: 'after a Guardian preflight denial in this session' });
            } else if (!workspace && data.executed === false && data.error?.type === 'permission.rejected' &&
                       message === 'Permission denied: shell') {
              recordDenial(data.sessionID, { reason: 'after a shell denial in this session' });
            }
          }
          if (event.type === 'permission.asked' && data?.action === 'shell' && data.id && data.sessionID) {
            const command = data.resources?.length === 1 ? data.resources[0] : undefined;
            const match = typeof command === 'string' && /^Set-Content -LiteralPath '([^']+)' -Value [a-z0-9_.-]+$/i.exec(command);
            pendingShell.set(data.id, { session: data.sessionID, file: newFixtureFile(match?.[1], workspace) });
          } else if (event.type === 'permission.replied' && data?.sessionID &&
                     pendingShell.get(data.requestID)?.session === data.sessionID) {
            const request = pendingShell.get(data.requestID);
            pendingShell.delete(data.requestID);
            if (data.reply === 'reject') {
              const previous = deniedSessions.get(data.sessionID);
              if (!previous || previous.files) {
                const files = request.file ? new Set([...(previous?.files ?? []), request.file]) : undefined;
                recordDenial(data.sessionID, { reason: 'after a shell denial in this session', files });
              }
            }
          } else if (event.type === 'session.deleted') {
            const sessionID = data?.sessionID ?? data?.info?.id;
            deniedSessions.delete(sessionID);
            if (!workspace && sessionID) {
              try {
                rmdirSync(denialMarker(sessionID));
              } catch (error) {
                if (error.code !== 'ENOENT') throw error;
              }
            }
            for (const [requestID, owner] of pendingShell) {
              if (owner.session === sessionID) pendingShell.delete(requestID);
            }
          }
        }
      } catch {
        // The tool hook keeps desktop actions blocked when the stream fails.
      } finally {
        listening = false;
      }
    })();
  },
};
