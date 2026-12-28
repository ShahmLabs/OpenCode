/**
 * Check that the Windows desktop is ready for Guardian acceptance.
 *
 * Name: guardian-desktop-readiness.mjs
 * Component: OpenCode Acceptance
 * Maintainer: HomeLab
 * Execution: Manual
 * Trigger: Developer or acceptance runner
 * Dependencies: Node.js and the OpenCode workspace
 * Permissions: Local evaluator account
 * Inputs: guardian desktop readiness configuration and local workspace
 * Outputs: guardian desktop readiness results
 * Logging: Caller output and diagnostics
 * ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
 * SideEffects: Runs the local check and may create evidence in the evaluation workspace.
 * Recovery: Preserve the failing output and repeat with the same inputs.
 */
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
