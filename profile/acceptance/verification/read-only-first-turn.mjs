/**
 * Apply the read-only rule to the first OpenCode turn.
 *
 * Name: read-only-first-turn.mjs
 * Component: OpenCode Acceptance
 * Maintainer: HomeLab
 * Execution: Plugin
 * Trigger: First session turn
 * Dependencies: Node.js and the OpenCode workspace
 * Permissions: Local evaluator account
 * Inputs: read only first turn configuration and local workspace
 * Outputs: First-turn policy decisions
 * Logging: Caller output and diagnostics
 * ExitCodes: Returns through the host plugin API.
 * SideEffects: Limits actions during the first turn.
 * Recovery: Unload the fixture plugin and start a clean session.
 */
export default {
  id: 'acceptance-read-only-first-turn',
  async setup(ctx) {
    const prompts = new Map();
    await ctx.session.hook('prompt', ({ sessionID }) => {
      if (sessionID) prompts.set(sessionID, (prompts.get(sessionID) ?? 0) + 1);
    });
    await ctx.permission.hook('evaluate', event => {
      if (event.action === 'edit' && (prompts.get(event.sessionID) ?? 0) < 2) {
        event.effect = 'deny';
        event.message = 'The first evaluation turn is read-only. Edit only after the next prompt.';
      }
    });
  },
};
