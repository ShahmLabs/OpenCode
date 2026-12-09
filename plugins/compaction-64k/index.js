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
