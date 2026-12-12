function compactCatalog(catalog) {
  const entries = [...catalog.matchAll(/<skill>([\s\S]*?)<\/skill>/g)];
  const lines = [];
  for (const [, entry] of entries) {
    const id = entry.match(/<id>([^<]+)<\/id>/)?.[1];
    const description = entry.match(/<description>([\s\S]*?)<\/description>/)?.[1];
    if (!id || !description) return catalog;
    const text = description.replace(/\s+/g, ' ').trim();
    const summary = text.length > 120 ? text.slice(0, 120).replace(/\s+\S*$/, '') + '…' : text;
    lines.push(`- ${id} — ${summary}`);
  }
  if (!lines.length) return catalog;
  return ['<available_skills>', 'Load full instructions with the skill tool using the exact ID.', ...lines, '</available_skills>'].join('\n');
}

export default {
  id: 'local-skill-catalog',
  async setup(ctx) {
    await ctx.session.hook('context', event => {
      for (const part of event.system) {
        if (part.type === 'text' && part.text.includes('<available_skills>')) {
          part.text = part.text.replace(/<available_skills>[\s\S]*?<\/available_skills>/, compactCatalog);
        }
      }
    });
  },
};
