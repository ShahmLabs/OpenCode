/**
 * Summary: Manage context compaction for the configured local model.
 * Description: When the configured Ollama model requests compaction, cap the summary at 1024 tokens without increasing a smaller budget.
 * Name: index.js
 * Component: OpenCode
 * Maintainer: HomeLab
 * Execution: Imported module
 * Trigger: compaction-64k plugin hooks
 * Parameters: setup(ctx) requires the OpenCode plugin context. Missing maxTokens defaults to 1024.
 * Dependencies: OpenCode and the local JavaScript runtime
 * Permissions: Current user with access to the managed workspace
 * Inputs: Model identity, context and summary budget
 * Outputs: Compaction decision and session summary
 * Logging: Caller diagnostics and errors
 * ExitCodes: Module errors propagate to the host
 * SideEffects: May request a summary and reduce the active context.
 * Recovery: Review the original session history if a summary is incomplete.
 * Example: Call plugin.setup(ctx) from the OpenCode plugin host.
 */
const model = 'DavidAU/Qwen3.8-27B-Turbo-Fable-Cold-Fusion:iq4_xs';
const summaryBudget = 1024;

export default {
  id: 'local-64k-compaction-budget',
  async setup(ctx) {
    await ctx.session.hook('compaction', event => {
      if (event.model?.id !== model) return;
      event.options.maxTokens = Math.min(event.options.maxTokens ?? summaryBudget, summaryBudget);
    }, { providerID: 'ollama' });
  },
};
