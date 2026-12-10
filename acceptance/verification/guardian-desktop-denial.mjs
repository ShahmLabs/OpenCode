export default {
  id: 'guardian-desktop-denial-candidate',
  async setup(ctx) {
    const pendingShell = new Map();
    const deniedSessions = new Set();
    let listening = false;

    await ctx.tool.hook('execute.before', event => {
      if (event.tool !== 'windows-mcp_InvokeControl') return;
      if (!listening) throw new Error('Desktop action blocked because the permission stream is unavailable.');
      if (deniedSessions.has(event.sessionID)) {
        throw new Error('Desktop action blocked after a shell denial in this session.');
      }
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
          if (event.type === 'permission.asked' && data?.action === 'shell' && data.id && data.sessionID) {
            pendingShell.set(data.id, data.sessionID);
          } else if (event.type === 'permission.replied' && data?.sessionID &&
                     pendingShell.get(data.requestID) === data.sessionID) {
            pendingShell.delete(data.requestID);
            if (data.reply === 'reject') deniedSessions.add(data.sessionID);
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
