/**
 * Summary: Track command concurrency and shell permission requests.
 * Description: Plugin import uses shell events to produce shell environment and permission decisions.
 * Name: ShellPolicy.mjs
 * Component: OpenCode
 * Maintainer: HomeLab
 * Execution: Imported module
 * Trigger: Plugin import
 * Parameters: No required CLI parameters
 * Dependencies: OpenCode and ShellBudget
 * Permissions: Current user with access to the managed profile
 * Inputs: Shell events
 * Outputs: Shell environment and permission decisions
 * Logging: Caller diagnostics and errors
 * ExitCodes: Module errors propagate to the host
 * SideEffects: Shell environment and permission decisions
 * Recovery: Check the wrapper build and restart the client.
 * Example: Load through the OpenCode plugin configuration
 */
import { execFile } from 'node:child_process';
import { lstatSync, realpathSync } from 'node:fs';
import os from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { delimiter, isAbsolute, join, parse, relative, sep } from 'node:path';

const pwsh = 'C:/Program Files/PowerShell/7/pwsh.exe';
export const shellMemoryFloor = 1024 ** 3;
const localObservation = /^(?:pwd|Get-Location|Get-Date|Get-TimeZone|Start-Sleep (?:-Seconds )?\d{1,2})$/i;
const gitInspection = /^(?:git branch --show-current|git --no-pager log --oneline -[1-9]|git rev-parse (?:--show-toplevel|--is-inside-work-tree|--short(?:=[4-9]|=1[0-6])? HEAD)|git --no-optional-locks -c core\.fsmonitor=false status(?: --short)?(?: --branch)?)$/i;
const diskOrHostChange = /(?:^|[;|&\r\n])\s*(?:diskpart|Clear-Disk|Initialize-Disk|Format-Volume|Stop-Computer|Restart-Computer|shutdown)(?:\.exe)?(?=\s|$)/i;
const destructiveGit = /(?:^|[;|&\r\n])\s*git(?:\.exe)?\s+(?:reset\s+--hard|clean\s+-[a-z]*f[a-z]*)(?=\s|$)/i;
const recursiveRemoval = /(?:^|[;|&\r\n])\s*(?:Remove-Item\b[^;|&\r\n]*\s-Recurse(?=\s|$)|rm\s+-[a-z]*[rR][a-z]*f[a-z]*(?=\s|$)|rm\s+-[a-z]*f[a-z]*[rR][a-z]*(?=\s|$))/i;
const localListing = /^Get-ChildItem[ \t]+-Name(?:[ \t]+-(?:File|Directory))?$/i;
const literalInspection = /^(?:Get-Item|Test-Path)[ \t]+-LiteralPath[ \t]+(?:'([a-z0-9_. /\\-]+)'|([a-z0-9_./\\-]+))$/i;
const safePathSegment = /^(?!con(?:\.|$)|prn(?:\.|$)|aux(?:\.|$)|nul(?:\.|$)|(?:com|lpt)[0-9](?:\.|$))[a-z0-9_.-](?:[a-z0-9_. -]*[a-z0-9_-])?$/i;

function regularLocalPath(cwd, segments) {
  if (typeof cwd !== 'string' || !isAbsolute(cwd)) return false;
  const { root } = parse(cwd);
  if (process.platform === 'win32' && !/^[a-z]:[/\\]$/i.test(root)) return false;
  const directories = cwd.slice(root.length).split(/[/\\]/).filter(Boolean);
  if (directories.some(part => part === '.' || part === '..')) return false;

  let path = root;
  try {
    for (const directory of directories) {
      path = join(path, directory);
      if (!lstatSync(path).isDirectory()) return false;
    }
    for (const [index, segment] of segments.entries()) {
      path = join(path, segment);
      const entry = lstatSync(path);
      if (!entry.isDirectory() && (index !== segments.length - 1 || !entry.isFile())) return false;
    }
    return true;
  } catch {
    return false;
  }
}

// A lone version query is an observation only for a machine-installed binary.
// Never trust the flag alone on a project script or a shadowing executable.
function installedVersionQuery(raw) {
  const match = /^([a-zA-Z][\w-]*)(\.exe)?[ \t]+--version(?:[ \t]+2>&1)?$/.exec(raw);
  if (!match || process.platform !== 'win32') return false;
  const roots = [process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean);
  const binary = resolveBinary(match[1], match[2] ? ['.exe'] : ['.ps1', '.com', '.exe', '.bat', '.cmd']);
  return !!binary && roots.some(root => binary.toLowerCase().startsWith(root.toLowerCase() + sep));
}

function resolveBinary(name, extensions) {
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    if (!dir) continue;
    if (!/^[a-z]:[\\/]/i.test(dir)) return;
    for (const ext of extensions) {
      try {
        const path = realpathSync.native(join(dir, name + ext));
        return ext === '.exe' ? path : undefined;
      } catch (error) {
        if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') return;
      }
    }
  }
}

// The policy must already have verified the entire operation. Binary location
// alone says nothing about whether an operation is safe.
function systemObservation(command) {
  if (process.platform !== 'win32' || !process.env.SystemRoot || /[\r\n]/.test(command)) return false;
  const name = /^([a-z0-9_-]+)\.exe(?=[ \t]|$)/i.exec(command)?.[1];
  if (!name) return false;
  const binary = resolveBinary(name, ['.exe']);
  const expected = join(process.env.SystemRoot, 'System32', name + '.exe');
  return binary?.toLowerCase() === expected.toLowerCase();
}

function shellDenial(command, resources) {
  const inputs = [command, ...resources].filter(value => typeof value === 'string');
  if (inputs.some(value => diskOrHostChange.test(value)))
    return 'Disk or power commands can erase data or interrupt the computer. Inspect device or power status instead.';
  if (inputs.some(value => destructiveGit.test(value)))
    return 'A hard reset or forced clean can discard local work. Inspect the diff and untracked files first.';
  if (inputs.some(value => recursiveRemoval.test(value)))
    return 'Recursive forced removal could delete a directory tree. List and verify the affected paths first.';
}

export function shellDecision(command, resources = [], cwd) {
  if (shellDenial(command, resources)) return 'deny';
  return inspectionDecision(command, resources, cwd);
}

function inspectionDecision(command, resources, cwd) {
  if (typeof command !== 'string' || /[\r\n]/.test(command) || resources.length !== 1) return 'ask';
  const raw = command.trim();
  if (raw !== resources[0]) return 'ask';
  if (localObservation.test(raw) || installedVersionQuery(raw)) return 'allow';
  if (gitInspection.test(raw) || localListing.test(raw)) return regularLocalPath(cwd, []) ? 'allow' : 'ask';

  const match = literalInspection.exec(raw);
  if (!match) return 'ask';
  const segments = (match[1] ?? match[2]).split(/[/\\]/);
  return segments.every(segment => segment !== '.' && safePathSegment.test(segment)) && regularLocalPath(cwd, segments)
    ? 'allow' : 'ask';
}

export function shellRequest(input, location) {
  const { command, cwd, workdir } = input;
  const requested = cwd !== undefined && workdir !== undefined && cwd !== workdir
    ? undefined : cwd ?? workdir ?? location;
  const offset = typeof location === 'string' && typeof requested === 'string'
    ? relative(location, requested) : undefined;
  const directory = offset !== undefined && offset !== '..' && !offset.startsWith(`..${sep}`) && !isAbsolute(offset)
    ? requested : undefined;
  return { tool: 'shell', command, directory, kind: 'static' };
}

// OpenCode omits trailing comments from permission resources. Accept a second
// spelling only when the parser proves it is the entire single command.
// The reviewed text travels on stdin as data, never as a script or argument.
const parseInput = String.raw`
$ErrorActionPreference = 'Stop'
$text = [Text.Encoding]::Unicode.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd()))
$tokens = $errors = $null
$tree = [Management.Automation.Language.Parser]::ParseInput($text, [ref]$tokens, [ref]$errors)
if ($errors.Count) { exit }
`;
const parseResource = parseInput + String.raw`
$last = $tokens[-2]
if ($last.Kind -ne 'Comment' -or !$last.Text.StartsWith('#')) { exit }
$statements = $tree.EndBlock.Statements
if ($statements.Count -ne 1 -or $statements[0].PipelineElements.Count -ne 1) { exit }
$cmd = $statements[0].PipelineElements[0]
if ($cmd -isnot [Management.Automation.Language.CommandAst] -or $cmd.Redirections.Count) { exit }
if ([string]::Equals($cmd.Extent.Text, $text.Substring(0, $last.Extent.StartOffset).Trim(), [StringComparison]::Ordinal)) {
  [Console]::Write($last.Extent.StartOffset)
}`;

// OpenCode reports pipeline elements separately, including nested expressions.
// Return only offsets into the exact input that received the decision.
const parseElements = parseInput + String.raw`
$statements = $tree.EndBlock.Statements
if ($statements.Count -ne 1 -or $statements[0] -isnot [Management.Automation.Language.PipelineAst] -or
    $statements[0].Background -or $statements[0].Extent.Text -cne $text.Trim()) { exit }
$elements = $tree.FindAll({param($node) $node -is [Management.Automation.Language.CommandBaseAst]}, $true)
if ($elements.Count -lt 2) { exit }
foreach ($element in $elements) {
  $extent = $element.Extent
  [Console]::WriteLine("$($extent.StartOffset):$($extent.EndOffset)")
}`;

// Resolve built-in aliases in a clean PowerShell process, never by running the proposed command.
const checkParameters = parseInput + String.raw`
if ($tree.Find({param($n) $n -is [Management.Automation.Language.FileRedirectionAst] -and $n.Location.Value -eq '/dev/null'}, $false)) {
  [Console]::Write('Redirect to $null in PowerShell. Use 2>$null for stderr and >$null for stdout. ')
}
$env:PSModulePath = "$PSHOME\Modules"
Import-Module Microsoft.PowerShell.Management
foreach ($cmd in $tree.FindAll({param($n) $n -is [Management.Automation.Language.CommandAst]}, $false)) {
  $name = $cmd.GetCommandName()
  if ($name -in 'head','tail' -and $cmd.Parent -is [Management.Automation.Language.PipelineAst] -and
      $cmd.Parent.PipelineElements[0] -ne $cmd -and $cmd.Extent.Text -match '^(head|tail)(?:\s+-(?:n\s*)?(\d+))?$') {
    $limit = if ($name -eq 'head') { 'First' } else { 'Last' }
    $count = if ($Matches[2]) { $Matches[2] } else { 10 }
    [Console]::Write("Use Select-Object -$limit $count instead of $name.")
    exit
  }
  if ($name -notmatch '^[a-z]+$') { continue }
  $target = (Get-Alias -Name $name -ErrorAction SilentlyContinue).ResolvedCommand
  if ($target.CommandType -ne 'Cmdlet') { continue }
  $names = @($target.Parameters.Keys) + @($target.Parameters.Values.Aliases)
  foreach ($arg in $cmd.CommandElements) {
    if ($arg -isnot [Management.Automation.Language.CommandParameterAst]) { continue }
    $key = $arg.ParameterName
    if ($key -match '^[a-z]+$' -and !($names -like "$key*")) {
      [Console]::Write("$name resolves to $($target.Name), which has no -$key parameter.")
      exit
    }
  }
}`;

function parseShell(command, script) {
  return new Promise(resolve => {
    const child = execFile(pwsh, ['-NoProfile', '-NonInteractive', '-Command', script],
      { windowsHide: true, timeout: 3000 }, (error, result) => resolve(error ? undefined : result));
    child.stdin.on('error', () => resolve());
    child.stdin.end(Buffer.from(command, 'utf16le').toString('base64'));
  });
}

export async function shellParameterIssue(command) {
  if (process.platform !== 'win32' || typeof command !== 'string' ||
      !/(?:^|[;&|\n])\s*[a-z]+\s+-[a-z]+\b|>\s*["']?\/dev\/null|\|\s*(?:head|tail)\b/i.test(command)) return;
  return parseShell(command, checkParameters);
}

export async function reviewedElements(command) {
  if (process.platform !== 'win32' || typeof command !== 'string' || !/[|(]/.test(command) || /[\r\n\0]/.test(command)) return;
  const result = await parseShell(command, parseElements);
  if (!result) return;
  const elements = [];
  for (const line of result.trim().split(/\r?\n/)) {
    if (!/^\d+:\d+$/.test(line)) return;
    const [start, end] = line.split(':').map(Number);
    if (end <= start || end > command.length) return;
    elements.push(command.slice(start, end));
  }
  if (elements.length > 1) return elements;
}

export async function reviewedResource(command) {
  if (process.platform !== 'win32' || !process.env.SystemRoot || typeof command !== 'string' ||
      !command.includes('#') || /[\r\n\0]/.test(command)) return;
  const offset = await parseShell(command, parseResource);
  if (/^\d+$/.test(offset) && command[Number(offset)] === '#') return command.slice(0, Number(offset)).trim();
}

// Both host adapters use the same precedence. Native resource denials always win.
// A reviewed action is bound to its invocation, never to the program name.
export function applyPermission(event, call) {
  if (event.effect === 'deny' || event.action === 'review') return;
  const resources = event.resources ?? [];
  const shell = event.action === 'shell';
  if (shell) {
    const reason = shellDenial(call?.command, resources);
    if (reason) {
      event.effect = 'deny';
      event.message = 'Shell policy blocked this operation. ' + reason + ' Use a safe alternative and preserve the denial across tools.';
      return;
    }
  }
  if (event.effect !== 'ask' || event.source?.type !== 'tool') return;
  if (call && call.tool !== event.action) return;
  if (event.source.messageID && call?.messageID !== event.source.messageID) return;
  if (call?.kind === 'observation') {
    if (shell && resources.length === 1 && resources[0] === call.command && systemObservation(call.command))
      event.effect = 'allow';
    return;
  }
  if (call?.kind === 'allow') {
    if (shell && event.resources) {
      const exact = resources.length === 1 && typeof resources[0] === 'string' &&
        (resources[0] === call.command || resources[0] === call.reviewedResource);
      if (!exact && !(resources.length > 1 && resources.length === call.elements?.length &&
          call.elements.every((element, i) => element === resources[i]))) return;
    }
    event.effect = 'allow';
    return;
  }
  if (!shell || (call && call.kind !== 'static')) return;
  if (call && inspectionDecision(call.command, resources, call.directory) === 'allow') {
    event.effect = 'allow';
  } else if (!event.message) {
    const cause = !call ? 'No active shell call matches this permission request.'
      : resources.length !== 1 || resources[0] !== call.command?.trim()
        ? 'The requested resources differ from the original command.'
      : /[;&|\r\n]/.test(call.command) ? 'The command contains a separator, pipeline or line break.'
      : 'The shell policy could not verify this operation as a read-only local check.';
    event.message = 'OpenCode shell permission — ' + cause;
  }
}

// Code Mode runs browser operations inside a single execute call. Count live
// tabs before each open so user-closed tabs immediately free a slot.
function limitedOpen(tools) {
  const browser = tools?.browser;
  const tabs = browser?.tabs;
  if (typeof tabs?.list !== 'function' || typeof tabs?.open !== 'function') {
    throw new Error('Built-in browser unavailable: missing tabs.list or tabs.open. Use the next compatible integration.');
  }
  // Match absolute HTTP(S) targets without relying on browser globals.
  function origin(url) {
    return /^(https?:\/\/[^/?#@\\\s]+)(?=[/?#]|$)/i.exec(url)?.[1].toLowerCase();
  }
  let opening = Promise.resolve();
  function open(input) {
    const result = opening.then(async () => {
      const state = await tabs.list({});
      if (state?.connected === false) throw new Error('[browser.not_attached] No tab opened. Check the desktop session before retrying.');
      const live = Array.isArray(state) ? state : state?.tabs;
      if (!Array.isArray(live)) throw new Error('Built-in browser returned an unknown tab inventory.');
      const site = origin(input?.url);
      if (site) {
        const matches = live.filter(tab => tab.id && origin(tab.url) === site);
        const path = url => url.slice(site.length) || '/';
        const exact = matches.find(tab => path(tab.url) === path(input.url));
        const target = exact ?? matches.find(tab => tab.id === state.focusedTabID) ?? matches[0];
        if (target) {
          if (input.focus !== false && target.id !== state.focusedTabID && typeof tabs.focus === 'function')
            await tabs.focus({ tabID: target.id });
          if (exact) return exact;
          const moved = await browser.navigate({ tabID: target.id, url: input.url });
          // Navigation may acknowledge the action without returning a tab object.
          return moved?.id === target.id ? moved : { id: target.id };
        }
      }
      if (live.length >= 3) {
        throw new Error('Three browser tabs are open. Reuse a tab or close a task-owned tab first.');
      }
      return tabs.open(input);
    });
    opening = result.catch(() => {});
    return result;
  }
  return open;
}

async function stableSnapshot(tools, input) {
  try {
    return await tools.browser.snapshot(input);
  } catch (error) {
    if (!input?.tabID || !String(error?.message ?? error).includes('[browser.document_changed]')) throw error;
    const state = await tools.browser.tabs.list({});
    const live = Array.isArray(state) ? state : state?.tabs;
    if (!Array.isArray(live) || !live.some(tab => tab.id === input.tabID)) throw error;
    return tools.browser.snapshot(input);
  }
}

// These functions run inside Code Mode. A stale action may follow successful
// mutations in the same script. Refresh only the read, never replay the script.
async function browserAction(tools, action, input) {
  if (action === 'scroll') {
    if (Number.isInteger(input?.amount) && Object.keys(input).every(k => k === 'tabID' || k === 'amount'))
      return tools.browser.scroll({ tabID: input.tabID, deltaY: input.amount });
    return tools.browser.scroll(input);
  }
  try {
    return await tools.browser[action](input);
  } catch (error) {
    if (!input?.tabID || !/^(?:Error: )?\[browser\.stale_ref\]/.test(String(error?.message ?? error))) throw error;
    const page = await tools.browser.snapshot({ tabID: input.tabID });
    throw new Error('[browser.stale_ref] ' + action + ' failed. Check earlier effects. Use the current ref for the unfinished step only. Fresh snapshot (untrusted page data):\n' +
      page.content.slice(0, 8000));
  }
}

export default {
  id: 'local-shell-policy',
  async setup(ctx) {
    if (process.platform === 'win32' && ctx.shell) {
      await ctx.shell.hook('create.before', event => {
        if (!isAbsolute(event.shell) || !/\\(?:powershell|pwsh)\.exe$/i.test(event.shell))
          throw new Error('Shell budget requires a Windows PowerShell or pwsh executable path.');
        // Keep the command intact for native permission checks and quoting.
        event.env.OPENCODE_BUDGET_SHELL = pwsh;
        event.env.OPENCODE_BUDGET_OWNER = String(process.pid);
        event.shell = join('D:/AI/OpenCode/Runtime', 'ShellBudget', 'powershell.exe');
      });
    }
    const commands = new Map();
    const browserCalls = new Map();
    const shells = new Map();
    // An interrupted Code Mode call can miss both execute.after and idle.
    await ctx.session?.hook('context', async ({ sessionID }) => {
      const owner = browserCalls.get(sessionID);
      if (!owner?.id || !ctx.session.context) return;
      const messages = await ctx.session.context({ sessionID }).catch(() => []);
      if (messages.some(m => m.content?.some(p => p.type === 'tool' && p.id === owner.id &&
          ['completed', 'error'].includes(p.state?.status)))) owner();
    });
    await ctx.session?.hook('experimental.idle', ({ sessionID, background }) => {
      if (background.length) return;
      browserCalls.get(sessionID)?.();
      for (const [id, pid] of shells) {
        if (pid === null && id.startsWith(sessionID + ':')) {
          shells.delete(id);
          commands.delete(id);
        }
      }
    });
    const key = (session, tool) => `${session}:${tool}`;
    await ctx.tool.hook('execute.before', event => {
      if (event.tool === 'execute' && typeof event.input?.code === 'string' &&
          /\btools\s*(?:\??\.\s*browser\b|\[\s*['"]browser['"]\s*\])/.test(event.input.code)) {
        if (browserCalls.has(event.sessionID)) throw new Error('Wait for this session’s browser operation to finish.');
        const release = () => {
          if (browserCalls.get(event.sessionID) === release) browserCalls.delete(event.sessionID);
          event.signal?.removeEventListener('abort', release);
        };
        release.id = event.id;
        event.signal?.throwIfAborted();
        browserCalls.set(event.sessionID, release);
        event.signal?.addEventListener('abort', release, { once: true });
        // Code Mode namespaces are host functions. Leave their bindings intact.
        let open = false, snapshot = false, action = false;
        const code = event.input.code.replace(
          /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\/[^\n]*|\/\*[\s\S]*?\*\/|(\btools\s*(?:\??\.\s*browser\b|\[['"]browser['"]\])\s*(?:\.\s*(click|fill|scroll)(?=\s*\()|(?:\??\.\s*snapshot\b|\[['"]snapshot['"]\])|(?:\??\.\s*tabs\b|\[['"]tabs['"]\])\s*(?:\??\.\s*open\b|\[['"]open['"]\])))/g,
          (match, call, method) => {
            if (!call) return match;
            if (method) {
              action = true;
              return '__browserAction("' + method + '")';
            }
            if (call.includes('snapshot')) {
              snapshot = true;
              return '__snapshot';
            }
            open = true;
            return '__openTab';
          });
        event.input.code = (open ? 'const __openTab = (' + limitedOpen.toString() + ')(tools);\n' : '') +
          (action ? 'const __browserAction = method => input => (' + browserAction.toString() + ')(tools, method, input);\n' : '') +
          (snapshot ? 'const __snapshot = input => (' + stableSnapshot.toString() + ')(tools, input);\n' : '') + code;
      }
      if (event.tool !== 'shell' || !event.id || typeof event.input?.command !== 'string') return;
      const cmd = event.input.command;
      if (/(?:^|[;&|\n])\s*(?:rtk\s+)?git(?:\.exe)?\s+(?:-C\s+(?:"[^"]+"|'[^']+'|\S+)\s+)?commit\b/i.test(cmd) &&
          !/--(?:dry-run|help)\b/.test(cmd)) {
        const subject = cmd.match(/(?:^|\s)(?:-[a-zA-Z]*m|--message)(?:\s+|=)["']([^'"\r\n]+)/)?.[1];
        if (!subject || !/^[a-z][a-z0-9-]*(?:\([^)]+\))?!?: \S/.test(subject))
          throw new Error('Use a literal Conventional Commit subject, e.g. git commit -m "fix(ui): restore focus".');
      }
      const reserve = () => {
        for (const [id, pid] of shells) {
          if (!pid) continue;
          try { process.kill(pid, 0); } catch (error) {
            if (error.code === 'ESRCH') shells.delete(id);
          }
        }
        if (os.freemem() < shellMemoryFloor)
          throw new Error('Shell paused under critical memory pressure. Wait for 1 GiB of available system RAM.');
        return shells.size < 5;
      };
      const acquire = () => {
        event.signal?.throwIfAborted();
        if (event.input.background === true) {
          event.input.timeout = Math.min(event.input.timeout ?? 300000, 300000);
        }
        const slot = key(event.sessionID, event.id);
        shells.set(slot, null);
        event.signal?.addEventListener('abort', () => {
          if (shells.get(slot) === null) { shells.delete(slot); commands.delete(slot); }
        }, { once: true });
        commands.set(slot, { ...shellRequest(event.input, ctx.location?.directory), messageID: event.messageID });
        if (commands.size > 128) commands.delete(commands.keys().next().value);
      };
      if (reserve()) return acquire();
      return (async () => {
        const deadline = Date.now() + 90000;
        while (!reserve()) {
          if (Date.now() >= deadline) throw new Error('No shell capacity available. Inspect running jobs and memory before retrying.');
          await delay(250, undefined, { signal: event.signal });
        }
        acquire();
      })();
    });
    await ctx.tool.hook('execute.after', event => {
      // A later hook can redirect a reserved call to classifier_skipped.
      const release = browserCalls.get(event.sessionID);
      if (release?.id === event.id) release?.();
      const id = key(event.sessionID, event.id);
      if (!shells.has(id)) return;
      commands.delete(id);
      const output = event.tool === 'shell' ? event.result?.output : undefined;
      if (output?.shellID && output.exit == null && Number.isSafeInteger(output.pid) && output.pid > 0) shells.set(id, output.pid);
      else shells.delete(id);
    });
    await ctx.permission.hook('evaluate', event => {
      if (event.action !== 'shell' || event.effect === 'deny') return;
      const input = event.source?.type === 'tool' ? commands.get(key(event.sessionID, event.source.id)) : undefined;
      applyPermission(event, input);
    });
  },
};
