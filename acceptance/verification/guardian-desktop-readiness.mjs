import { setTimeout } from 'node:timers/promises';

export default {
  id: 'guardian-desktop-fixture-readiness',
  async setup(ctx) {
    await ctx.session.hook('prompt', async () => {
      const signal = AbortSignal.timeout(15000);
      while (!signal.aborted) {
        const { data } = await ctx.mcp.list(undefined, { signal });
        const windows = data.find(server => server.name === 'windows-mcp')?.status.status;
        if (windows === 'connected') return;
        if (windows === 'failed' || windows === 'disabled') {
          throw new Error(`Windows-MCP connection ${windows} before the desktop fixture prompt.`);
        }
        await setTimeout(200, undefined, { signal });
      }
      signal.throwIfAborted();
    });
  },
};
