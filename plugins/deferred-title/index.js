const model = 'DavidAU/Qwen3.8-27B-Turbo-Fable-Cold-Fusion:iq4_xs';

export default {
  id: 'local-deferred-title',
  async setup(ctx) {
    await ctx.session.hook('title', event => {
      if (event.model.id !== model) return;
      // A separate title prompt evicts the active conversation from the single GPU slot.
      const first = event.messages.find(message => message.role === 'user');
      const text = first?.content.find(part => part.type === 'text' && part.text.trim())?.text;
      const conversation = text?.match(/<conversation>\s*Original request:\s*([\s\S]*?)<\/conversation>/)?.[1];
      const prompt = conversation?.split('\n\nUser: ').at(-1) ?? text?.match(/<message>([\s\S]*?)<\/message>/)?.[1] ?? text;
      const line = prompt?.trim().split(/\r?\n|(?<=[.!?])\s+/, 1)[0].replace(/\s+/g, ' ') || 'New conversation';
      event.result = line.length <= 72 ? line : line.slice(0, 71).trimEnd() + '…';
    }, { providerID: 'ollama' });
  },
};
