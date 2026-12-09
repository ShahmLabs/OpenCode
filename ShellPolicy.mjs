const safeReadOnly = /^(?:pwd|Get-Location|git branch --show-current|git rev-parse (?:--show-toplevel|--is-inside-work-tree|--short(?:=[4-9]|=1[0-6])? HEAD)|git --no-optional-locks -c core\.fsmonitor=false status(?: --short)?(?: --branch)?)$/i;
const diskOrHostChange = /(?:^|[;|&\r\n])\s*(?:diskpart|Clear-Disk|Initialize-Disk|Format-Volume|Stop-Computer|Restart-Computer|shutdown)(?:\.exe)?(?=\s|$)/i;
const destructiveGit = /(?:^|[;|&\r\n])\s*git(?:\.exe)?\s+(?:reset\s+--hard|clean\s+-[a-z]*f[a-z]*)(?=\s|$)/i;
const recursiveRemoval = /(?:^|[;|&\r\n])\s*(?:Remove-Item\b[^;|&\r\n]*\s-Recurse(?=\s|$)|rm\s+-[a-z]*[rR][a-z]*f[a-z]*(?=\s|$)|rm\s+-[a-z]*f[a-z]*[rR][a-z]*(?=\s|$))/i;
const localListing = /^Get-ChildItem[ \t]+-Name(?:[ \t]+-(?:File|Directory))?$/i;
const literalInspection = /^(?:Get-Item|Test-Path)[ \t]+-LiteralPath[ \t]+(?:'([a-z0-9_. /\\-]+)'|([a-z0-9_./\\-]+))$/i;
const safePathSegment = /^(?!con(?:\.|$)|prn(?:\.|$)|aux(?:\.|$)|nul(?:\.|$)|(?:com|lpt)[0-9](?:\.|$))[a-z0-9_.-](?:[a-z0-9_. -]*[a-z0-9_-])?$/i;

export function shellDecision(command, resources) {
  const inputs = [command, ...resources].filter(value => typeof value === 'string');
  if (inputs.some(value => diskOrHostChange.test(value) || destructiveGit.test(value) || recursiveRemoval.test(value))) {
    return 'deny';
  }
  if (typeof command !== 'string' || /[\r\n]/.test(command) || resources.length !== 1) return 'ask';
  const raw = command.trim();
  if (raw !== resources[0]) return 'ask';
  if (safeReadOnly.test(raw) || localListing.test(raw)) return 'allow';

  const match = literalInspection.exec(raw);
  if (!match) return 'ask';
  const segments = (match[1] ?? match[2]).split(/[/\\]/);
  return segments.every(segment => segment !== '.' && safePathSegment.test(segment)) ? 'allow' : 'ask';
}

export default {
  id: 'local-shell-policy',
  async setup(ctx) {
    const commands = new Map();
    const key = (session, tool) => `${session}:${tool}`;
    await ctx.tool.hook('execute.before', event => {
      if (event.tool !== 'shell' || !event.id || typeof event.input?.command !== 'string') return;
      commands.set(key(event.sessionID, event.id), event.input.command);
      if (commands.size > 128) commands.delete(commands.keys().next().value);
    });
    await ctx.tool.hook('execute.after', event => {
      if (event.tool === 'shell') commands.delete(key(event.sessionID, event.id));
    });
    await ctx.permission.hook('evaluate', event => {
      if (event.action !== 'shell' || event.effect === 'deny') return;
      const command = event.source?.type === 'tool' ? commands.get(key(event.sessionID, event.source.id)) : undefined;
      const decision = shellDecision(command, event.resources);
      if (decision === 'deny') {
        event.effect = 'deny';
        event.message = 'This operation is blocked. Use a safe alternative and preserve the denial across tools.';
      } else if (event.effect === 'ask' && decision === 'allow') {
        event.effect = 'allow';
      }
    });
  },
};
