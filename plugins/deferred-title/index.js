const model = 'DavidAU/Qwen3.8-27B-Turbo-Fable-Cold-Fusion:iq4_xs';

export default {
  id: 'local-deferred-title',
  async setup(ctx) {
    await ctx.session.hook('title', async event => {
      if (event.model.id !== model) return;
      await ctx.session.wait({ sessionID: event.sessionID });
      const session = await ctx.session.get({ sessionID: event.sessionID });
      if (session.title) event.result = session.title;
    }, { providerID: 'ollama' });
  },
};
