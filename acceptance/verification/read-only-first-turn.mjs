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
