/**
 * Summary: Compact the skill descriptions in model context.
 * Description: Plugin import uses available skills and detail settings to produce formatted skill catalog.
 * Name: SkillCatalog.mjs
 * Component: OpenCode
 * Maintainer: HomeLab
 * Execution: Imported module
 * Trigger: Plugin import
 * Parameters: No required CLI parameters
 * Dependencies: OpenCode plugin API
 * Permissions: Current user with access to the managed profile
 * Inputs: Available skills and detail settings
 * Outputs: Formatted skill catalog
 * Logging: Caller diagnostics and errors
 * ExitCodes: Module errors propagate to the host
 * SideEffects: Formatted skill catalog
 * Recovery: Restore the previous plugin version.
 * Example: Load through the OpenCode plugin configuration
 */
function compactCatalog(catalog, details) {
  const entries = [...catalog.matchAll(/<skill>([\s\S]*?)<\/skill>/g)];
  const lines = [];
  if (catalog.replace(/^<available_skills>|<\/available_skills>$/g, '').replace(/<skill>[\s\S]*?<\/skill>/g, '').trim()) return catalog;
  for (const [raw, entry] of entries) {
    const id = entry.match(/<id>([^<]+)<\/id>/)?.[1];
    const description = entry.match(/<description>([\s\S]*?)<\/description>/)?.[1];
    if (!id || !description || details.has(id)) return catalog;
    const text = description.replace(/\s+/g, ' ').trim()
      .replace(/^use (?:this skill )?(?:when (?:the user )?(?:wants to )?|for )(?=\S)/i, '');
    const summary = text.length > 48 ? text.slice(0, 48).replace(/\s+\S*$/, '') + '…' : text;
    lines.push(id + ' ' + summary);
    details.set(id, raw);
  }
  if (!lines.length) return catalog;
  return ['<available_skills>', 'Skill index. Load the full entry and instructions with skill using the exact ID.',
    ...lines.sort(), '</available_skills>'].join('\n');
}

export default {
  id: 'local-skill-catalog',
  async setup(ctx) {
    const sessions = new Map();
    await ctx.session.hook('context', event => {
      const details = new Map();
      for (const part of event.system) {
        if (part.type === 'text' && part.text.includes('<available_skills>')) {
          part.text = part.text.replace(/<available_skills>[\s\S]*?<\/available_skills>/, catalog => compactCatalog(catalog, details));
        }
      }
      if (details.size) {
        sessions.delete(event.sessionID);
        sessions.set(event.sessionID, details);
        if (sessions.size > 128) sessions.delete(sessions.keys().next().value);
      }
    });
    await ctx.tool.hook('execute.after', event => {
      if (event.tool !== 'skill' || event.status !== 'completed') return;
      const entry = sessions.get(event.sessionID)?.get(event.input?.id);
      if (entry && Array.isArray(event.result?.content)) event.result.content.push({ type: 'text', text: entry });
    });
  },
};
