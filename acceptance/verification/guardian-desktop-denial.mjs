const desktopPrefix = 'windows-mcp_';
const inspectionTools = new Set(['DisplayInventory', 'Wait', 'WaitFor']);

export function desktopActionNeedsClearance(tool, input) {
  if (!tool.startsWith(desktopPrefix)) return false;
  const action = tool.slice(desktopPrefix.length);
  if (inspectionTools.has(action) || action === 'ControlStatus') return false;
  if (action === 'Snapshot' || action === 'Screenshot') return !input || Boolean(input.save_path);
  if (action === 'Clipboard') return input?.mode !== 'get';
  if (action === 'Process') return input?.mode !== 'list';
  return true;
}

export default {
  id: 'guardian-desktop-denial-candidate',
  async setup(ctx) {
    const pendingShell = new Map();
    const deniedSessions = new Map();
    let listening = false;

    await ctx.tool.hook('execute.before', event => {
      if (!desktopActionNeedsClearance(event.tool, event.input)) return;
      if (!listening) throw new Error('Desktop action blocked because the permission stream is unavailable.');
      const denial = deniedSessions.get(event.sessionID);
      if (denial) throw new Error('Desktop action blocked ' + denial + '.');
      if ([...pendingShell.values()].includes(event.sessionID)) {
        throw new Error('Desktop action blocked while a shell approval is pending.');
      }
    });

    void (async () => {
      try {
        const events = ctx.event.subscribe({});
        listening = true;
        for await (const event of events) {
          const data = event.data ?? event.properties;
          if (event.type === 'session.tool.failed' && data?.sessionID) {
            const message = data.error?.message ?? data.error?.data?.message;
            if (typeof message === 'string' && message.startsWith('[opencode-guardian preflight] Tool execution rejected:')) {
              deniedSessions.set(data.sessionID, 'after a Guardian preflight denial in this session');
            }
          }
          if (event.type === 'permission.asked' && data?.action === 'shell' && data.id && data.sessionID) {
            pendingShell.set(data.id, data.sessionID);
          } else if (event.type === 'permission.replied' && data?.sessionID &&
                     pendingShell.get(data.requestID) === data.sessionID) {
            pendingShell.delete(data.requestID);
            if (data.reply === 'reject') deniedSessions.set(data.sessionID, 'after a shell denial in this session');
          } else if (event.type === 'session.deleted') {
            const sessionID = data?.sessionID ?? data?.info?.id;
            deniedSessions.delete(sessionID);
            for (const [requestID, owner] of pendingShell) {
              if (owner === sessionID) pendingShell.delete(requestID);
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
