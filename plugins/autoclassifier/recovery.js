/**
 * Summary: Persist and retrieve session checkpoints.
 * Description: Plugin import uses session id and working directory to produce workflow checkpoint files.
 * Name: recovery.js
 * Component: OpenCode
 * Maintainer: HomeLab
 * Execution: Imported module
 * Trigger: Plugin import
 * Parameters: No required CLI parameters
 * Dependencies: Node.js
 * Permissions: Current user with access to the managed profile
 * Inputs: Session ID and working directory
 * Outputs: Workflow checkpoint files
 * Logging: Caller diagnostics and errors
 * ExitCodes: Module errors propagate to the host
 * SideEffects: Workflow checkpoint files
 * Recovery: Restore a verified checkpoint before resuming.
 * Example: Load through the OpenCode plugin configuration
 */
import { controlError, inventoryConnection, inventoryProbe, route } from './browser.js';
import { isDeepStrictEqual } from 'node:util';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { delimiter, join, resolve } from 'node:path';

export const delayPrefix = /^(?:[ \t]*Start-Sleep[ \t]+(?:-(?:Seconds|Milliseconds)[ \t]+)?\d+[ \t]*;[ \t]*)+/i;

const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const inspect = /^(read|glob|grep|list|question|todowrite|skill|websearch|webfetch|browse_(status|tabs|snapshot))$/;
const checks = /(?:^|\s)(test|build|check|lint|pytest|unittest|vitest)(?=\s|$)/;
const emptySuite = /^\s*(?:Ran 0 tests?\b|NO TESTS RAN\b|no tests (?:found|collected)\b)/im;
const resume = /^(?:continue|resume|keep going|go on|try again|retry|status|progress|any updates?|what are you doing(?: right now)?|are you stuck|\?+)[.!? ]*$/i;
const sanitize = value => String(value ?? '').replace(/^.*(?:password|token|secret|api.key|authorization|bearer|[a-z0-9_-]{40,}).*$/gim, '[redacted]').slice(0, 600);
const objective = goal => String(goal ?? '').split('\nUser correction: ').map(sanitize)
  .filter((_, i, a) => i === 0 || i >= a.length - 4).join('\nUser correction: ');

export function checkpoint(sessionID, directory) {
  if (!process.env.LOCALAPPDATA || !/^ses_[a-zA-Z0-9]+$/.test(sessionID)) return;
  const root = join('D:/AI/OpenCode/Runtime', 'state', 'workflow');
  const file = join(root, hash([directory, sessionID]) + '.json');
  return {
    read() {
      if (!existsSync(file)) return;
      return JSON.parse(readFileSync(file, 'utf8'));
    },
    save(state) {
      mkdirSync(root, { recursive: true });
      const tmp = file + '.' + randomUUID();
      const { recovery, browser, restricted, controlStopped, files } = state;
      writeFileSync(tmp, JSON.stringify({ goal: objective(state.goal), objective: state.objective && sanitize(state.objective), recovery, browser, restricted,
        controlStopped, files, failures: [...state.failures].slice(-40) }), { flag: 'wx' });
      renameSync(tmp, file);
    },
  };
}

export function restore(previous, saved, goal) {
  if (previous || !saved || (goal && !resume.test(goal.trim()) &&
      !/^(?:no\b|actually|also|and\b|instead|continue\b|correction\b|please also)/i.test(goal.trim()))) return previous;
  // Older browser checkpoints included desktop control as their last fallback.
  let browser = saved.browser;
  if (browser?.order.includes('desktop') && route(saved.goal ?? '')?.order[0] !== 'desktop')
    browser = { ...browser, order: browser.order.filter(mode => mode !== 'desktop') };
  if (saved.recovery?.blocker && !saved.failures?.length) {
    saved = { ...saved, recovery: { ...saved.recovery } };
    clearBlocker(saved.recovery);
  }
  return { ...saved, browser, failures: new Map(saved.failures), versions: new Map(), missing: new Set(),
    sources: new Set(), numbers: new Map(), fields: new Map(), report: !!saved.files };
}

function clearBlocker(r) {
  delete r.blocker;
  delete r.blockerKey;
  delete r.error;
  delete r.diagnose;
  delete r.hypothesis;
}

function resolved(state, key) {
  const r = state.recovery;
  state.failures.delete(key);
  delete r.attempts[key];
  if (r.blockerKey === key || !state.failures.size) clearBlocker(r);
}

export function operation({ tool, input = {} }) {
  let value = input.command ?? input.code ?? input;
  if (tool === 'glob' && input.pattern && process.platform === 'win32' && !input.caseSensitive)
    value = { ...input, pattern: input.pattern.toLowerCase() };
  return hash([tool, input.cwd ?? input.workdir, value]);
}

export function strategy({ tool, input = {} }) {
  const code = (input.command ?? input.code ?? '').trim().toLowerCase();
  if (!code) return operation({ tool, input });
  const cwd = input.cwd ?? input.workdir;
  if (/tools\.browser\.tabs\.list\b/.test(code) && !/(?:__opentab|__snapshot|tools\.browser\.(?!tabs\.list\b))/.test(code))
    return hash([cwd, 'tab inventory', null]); // Preserve saved inventory keys.
  const url = code.match(/https?:\/\/[^\s"'?]+/i)?.[0];
  if (url) return hash([cwd, 'request', url, code.match(/\b(get|post|put|delete|patch)\b/)?.[0] ?? 'get']);
  const module = code.match(/(?:\bimport\s+|\brequire\s*\(\s*['"]|\bfrom\s+['"]?|\b(?:pip3?|npm|pnpm|yarn|uv pip)\s+(?:install|add|i)\s+)([\w.-]+)/)?.[1];
  const dependency = /\bpassword_hash\b|\bbcrypt\b/.test(code) ? 'bcrypt' : module;
  if (dependency) return hash([cwd, 'dependency', dependency]);
  if (tool === 'execute') return operation({ tool, input });
  const task = code.replace(/^rtk\s+/, '')
    .replace(/\s+/g, ' ').replace(/(?:\s+[>|].*)$/, '').replace(/\s+--(?:verbose|quiet|debug)\b/g, '');
  return hash([cwd, task]);
}

// Keep pending and denied operations grouped. A corrected browser script can target the same URL.
function retryGroup(event, group) {
  if (event.tool === 'execute' && /\btools\.browser\.(?!tabs\.list\b)/.test(event.input?.code)) return operation(event);
  return event.tool === 'shell' ? operation(event) : group;
}

// stableSnapshot retries just the read after confirming that the original tab still exists.
function recoveredSnapshot(calls, index) {
  const [read, list, retry] = calls.slice(index, index + 3);
  return read.tool === 'browser.snapshot' && read.input?.tabID &&
    list?.tool === 'browser.tabs.list' && list.status === 'completed' &&
    retry?.tool === read.tool && retry.status === 'completed' && retry.input?.tabID === read.input.tabID;
}

export function outcome(event) {
  const result = event.result;
  const exit = result?.metadata?.exit ?? result?.output?.exit;
  const text = [event.error?.message ?? (typeof event.error === 'string' ? event.error : ''), result?.content?.filter(p => p.type === 'text').map(p => p.text).join('\n'),
    typeof result?.output === 'string' ? result.output : result?.output?.stderr,
    result?.structuredContent?.reason].filter(Boolean).join('\n').trim().slice(0, 8192);
  if (event.tool === 'classifier_skipped' || event.status === 'skipped') return 'skipped';
  if (event.tool === 'shell' && checks.test(event.input?.command) && emptySuite.test(text)) return 'failed';
  const browserError = controlError(event);
  if (/user_stopped_control|user stopped windows mcp computer control/i.test(browserError)) return 'cancelled';
  // A navigation invalidates the old document, not the tab. Allow the read-only snapshot retry.
  if (/^browser[_.]snapshot$/.test(event.tool) && /\[browser\.document_changed\]/i.test(browserError))
    return 'stale';
  // Reconnect only when the browser explicitly rejected the action before execution.
  if ((event.tool === 'execute' || /^browser[_.]/.test(event.tool)) &&
      /\[browser\.(?:not_attached|disconnected)\].*No action ran\./i.test(browserError) &&
      !result?.metadata?.toolCalls?.some(call => call.status !== 'error' && call.status !== 'failed') &&
      !/Tool calls that already ran/i.test(text)) return 'disconnected';
  if (event.status === 'error' || result?.metadata?.error === true || result?.isError || result?.is_error || (Number.isInteger(exit) && exit !== 0)) {
    if (/permission denied|approval denied|user denied/i.test(text)) return 'denied';
    if (inventoryProbe(event.tool, event.input) && /\[browser\.(?:not_attached|disconnected)\]|unknown tool ['"]browser\.tabs\.list['"]|built-in browser unavailable/i.test(text)) return 'disconnected';
    if (/^(?:Error: )?Invalid arguments for tool\b/i.test(text)) return 'failed';
    if (/^\s*(?:Reference|Syntax|Type)Error:/im.test(text)) return 'failed';
    if (/\b(?:timed? ?out|timeout(?:error)?|etimedout)\b/i.test(text)) return 'timed out';
    if (/interrupt|aborted|cancelled/i.test(text)) return 'interrupted';
    return 'failed';
  }
  if (event.status !== 'completed') return event.status ?? 'unverified';
  if (inventoryConnection(event) === false) return 'disconnected';
  const calls = result?.metadata?.toolCalls;
  if (calls?.some((call, i) => (call.status === 'error' || call.status === 'failed') &&
      (!text || /^(?:null|\{\}|Skipped\b)/.test(text) || !recoveredSnapshot(calls, i)))) return 'failed';
  if (text === 'null' && calls?.length && calls.every(call => call.tool === 'browser.tabs.list')) return 'failed';
  const body = result?.structuredContent ?? result?.output;
  if (body?.error || body?.ok === false || body?.success === false || Number(body?.status) >= 400) return 'failed';
  if (result?.output?.shellID && exit == null) return 'running';
  // Error lines in retrieved logs describe the application, not the log reader.
  if (event.tool === 'shell' && exit === 0 && /^try \{ docker(?:\.exe)? logs .* \} catch \{ throw \}; exit \$LASTEXITCODE$/i.test(event.input?.command?.replace(delayPrefix, '')))
    return 'completed';
  if (!inspect.test(event.tool) && /^(?:shell|execute|browse_|windows-mcp_)/.test(event.tool)) {
    if (/^Skipped[.: ]/i.test(text)) return 'skipped';
    if (/^(?:HTTP(?:\/[\d.]+)? [45]\d\d|(?:Type|Reference|Syntax|ModuleNotFound)?Error:|fatal:|Cannot find module |[\w.-]+: .*not recognized)/im.test(text)) return 'failed';
    if (text.startsWith('{')) {
      try {
        const body = JSON.parse(text);
        if (body.error || body.ok === false || body.success === false || Number(body.status) >= 400) return 'failed';
      } catch { /* Mixed output requires a separate verification step. */ }
    }
  }
  return 'completed';
}

export function start(state, event) {
  // Tab inventory is read-only. A cancelled probe must never own a pending action.
  if (inventoryProbe(event.tool, event.input)) return;
  const r = state.recovery ??= { pending: {}, attempts: {}, evidence: [], unchanged: 0, plan: [] };
  const key = operation(event);
  r.pending[key] = { tool: event.tool, since: Date.now(), strategy: strategy(event), status: 'pending', call: event.id };
}

// Schema rejection leaves no live job or nested ID in session history.
function clearRejectedInput(pending, result) {
  const name = result?.content?.[0]?.text?.match(/^(?:Error: )?Invalid arguments for tool ["']browser[_.](wait|scroll|click|fill)["']/i)?.[1];
  if (!name) return;
  for (const call of result?.metadata?.toolCalls ?? []) {
    if (call.tool !== 'browser.' + name || call.status !== 'error' || !call.input) continue;
    const tool = 'browser_' + name;
    const key = operation({ tool, input: call.input });
    if (pending[key]?.tool === tool && !pending[key].job) delete pending[key];
  }
}

// Only a terminal interruption of this entire script is recoverable. The tab may
// already exist, so leave selection to limitedOpen's live inventory check.
function tabInspection(input) {
  if (typeof input?.code !== 'string') return false;
  const open = /^const\s+(\w+)\s*=\s*await\s+tools\.browser\.tabs\.open\(\s*\{\s*url\s*:\s*(["'])https?:\/\/[^\s"'\\]+\2\s*\}\s*\)\s*;\s*/.exec(input.code.trim());
  if (!open) return false;
  const read = /^const\s+(\w+)\s*=\s*await\s+tools\.browser\.snapshot\(\s*\{\s*tabID\s*:\s*(\w+)\.id\s*\}\s*\)\s*;\s*return\s+\1\.content;?$/.exec(input.code.trim().slice(open[0].length));
  return read?.[2] === open[1];
}

export async function reconcile(state, readMessages, now = Date.now(), newTurn = false) {
  const r = state.recovery;
  if (!r) return;
  const stale = Object.entries(r.pending).filter(([, item]) =>
    item.call && ((newTurn && item.tool === 'execute') || now - (item.checked ?? item.since) >= 90000) && !item.status.startsWith('waiting'));
  if (!stale.length) return;
  const messages = await readMessages().catch(() => []);
  for (const [key, item] of stale) {
    if (r.pending[key] !== item) continue;
    item.checked = now;
    const part = messages.flatMap(m => m.content ?? []).find(p => p.type === 'tool' && p.id === item.call);
    const result = part?.state;
    if (!result || item.job || !['completed', 'error'].includes(result.status)) {
      if (!result && !item.job) item.status = 'unverified';
      continue;
    }
    const status = outcome({ tool: item.tool, status: result.status, result, error: result.error });
    if (status === 'running') {
      item.status = status;
      item.job = result.output.shellID;
      continue;
    }
    if (item.tool === 'execute' && status === 'interrupted' && tabInspection(result.input)) {
      delete r.pending[key];
      r.last = { tool: item.tool, status };
      state.failures.delete(key);
      continue;
    }
    if (!['completed', 'failed', 'denied', 'cancelled'].includes(status)) continue;
    if (item.tool === 'execute' && status === 'failed') clearRejectedInput(r.pending, result);
    delete r.pending[key];
    r.last = { tool: item.tool, status };
    if (status === 'completed') resolved(state, key);
    else {
      state.failures.set(key, item.tool + ' ' + status);
      if (status === 'cancelled') state.controlStopped = true;
      if (status === 'denied') (r.denied ??= []).push(item.strategy);
      const retry = item.tool === 'shell' ? key : item.strategy;
      r.attempts[retry] = (r.attempts[retry] ?? 0) + 1;
    }
  }
  return true;
}

const pendingNotice = 'Operation already pending or unverified. Inspect its existing result before resubmitting.';

export function guard(state, event, warn = () => {}) {
  const r = state.recovery;
  if (!r) return;
  const group = strategy(event);
  if (r.denied?.includes(group)) return 'Permission denied for this operation. Do not try another tool.';
  if (state.browser?.detached && inventoryProbe(event.tool, event.input)) return;
  if (inspect.test(event.tool)) return;
  const active = r.pending[operation(event)] ?? Object.values(r.pending).find(item => item.strategy === group);
  if (active) return pendingNotice;
  const retry = retryGroup(event, group);
  if (r.attempts[retry] >= 2 && !r.reassessed) warn('This strategy failed twice. Consider whether the conditions have changed.');
  else if (r.diagnose && r.diagnose === retry) warn('Repeated error. Consider checking the previous result for a different approach.');
}

// Compare complete call/result pairs. Never infer success from the number of calls.
function step(messages, i) {
  const source = messages[i - 1], reply = messages[i];
  if (source?.role !== 'assistant' || reply?.role !== 'tool' ||
      !Array.isArray(source.content) || !Array.isArray(reply.content) || !reply.content.length) return;
  const calls = source.content.filter(p => p.type !== 'reasoning' && p.type !== 'text');
  const updates = source.content.filter(p => p.type === 'text').map(p => p.text);
  if (calls.length !== reply.content.length || !calls.every((call, j) => {
    const part = reply.content[j];
    return call.type === 'tool-call' && call.name && call.id && call.id === part.id &&
      part.type === 'tool-result' && part.result;
  })) return;
  return { updates, calls: calls.map(({ name, input }, j) => [name, input, reply.content[j].result]) };
}

// Keep one complete cycle and its multiplicity in the outgoing view only.
export function compactCycles(messages) {
  const feedback = foldFeedback(messages);
  const steps = new Map();
  const at = i => {
    if (!steps.has(i)) steps.set(i, step(messages, i));
    return steps.get(i);
  };
  for (let end = messages.length - 1; end > 0; end--) {
    if (!at(end)) continue;
    for (let width = 1; width <= 4 && end >= 4 * width - 1; width++) {
      const span = width * 2;
      const same = offset => {
        for (let j = 0; j < span; j += 2) {
          const current = at(end - j);
          if (!current || !isDeepStrictEqual(current, at(end - offset - j))) return false;
        }
        return true;
      };
      let count = 1;
      while (end >= (count + 1) * span - 1 && same(count * span)) count++;
      if (count === 1) continue;
      const last = messages[end], part = last.content.at(-1), result = part.result;
      const note = '\n\nWorkflow context (separate from tool output)\nRepeated tool sequence: ' + count +
        ' identical cycles of ' + width + ' step(s). Count possible side effects from every attempt. Repetition is not proof of success. ' +
        'Reconsider the outstanding goal from the evidence above. What different action would advance it? ' +
        'If the answer is already available, use it. A repeat may be useful if something changed.' +
        (feedback.get(last) ?? '');
      let value = result.value;
      if (typeof value === 'string') value += note;
      else if (result.type === 'content' && Array.isArray(value)) value = [...value, { type: 'text', text: note }];
      else if (typeof value?.error?.message === 'string')
        value = { ...value, error: { ...value.error, message: value.error.message + note } };
      else break;
      messages[end] = { ...last, content: [...last.content.slice(0, -1), { ...part, result: { ...result, value } }] };
      for (let j = end - 1; j > end - span; j -= 2)
        messages[j] = { ...messages[j], content: messages[j].content.filter(p => p.type !== 'reasoning') };
      const start = end - count * span + 1;
      messages.splice(start, (count - 1) * span);
      end = start;
      break;
    }
  }
}

// Internal feedback executes no action. Repeated calls to it can teach the model
// to alternate diagnostics and the same inspection, even at irregular intervals.
function foldFeedback(messages) {
  const notes = new Map();
  for (let end = messages.length - 1; end > 0; end--) {
    if (messages[end].role !== 'tool') continue;
    const diagnostics = [];
    let observation, last, repeats = 0, i = end;
    for (; i > 0; i -= 2) {
      const pair = step(messages, i);
      if (pair?.calls.length !== 1 || pair.updates.length) break;
      const [name, input, result] = pair.calls[0];
      if (name === 'tool_feedback' && ['authentication', 'change-auth'].includes(input?.id)) {
        diagnostics.push(i);
        continue;
      }
      if (observation && !isDeepStrictEqual(pair, observation)) break;
      if (typeof result.value !== 'string' && !(result.type === 'content' && Array.isArray(result.value))) break;
      last ??= messages[i];
      observation = pair;
      repeats++;
    }
    // A diagnostic before this run belongs to the preceding observation.
    if (observation) {
      while (diagnostics.at(-1) === i + 2) i = diagnostics.pop();
    }
    if (diagnostics.length && repeats >= 2) {
      for (const index of diagnostics) messages.splice(index - 1, 2);
      notes.set(last, ' Authentication proposals not executed: ' + diagnostics.length +
        '. Sign-in is unverified. Consider a different authorized step or identify the missing input while continuing independent work.');
    }
    if (i < end) end = i + 1;
  }
  return notes;
}

// Only coalesce confirmed read-only calls. Never persist live tab handles in a checkpoint.
const pageReads = new WeakMap();

export function pageContext(state, messages) {
  if (!Array.isArray(messages)) return;
  compactCycles(messages);
  const run = pageReads.get(state);
  if (!run || run.ids.length < 2) return;
  const latest = messages.at(-1);
  if (latest?.role !== 'tool' || latest.content?.at(-1)?.id !== run.ids.at(-1)) return;
  const earlier = new Set(run.ids.slice(0, -1));
  for (let i = messages.length - 3; i > 0; i--) {
    const result = messages[i], source = messages[i - 1];
    if (result.role === 'user') break;
    if (result.role !== 'tool' || result.content?.length !== 1 || source.role !== 'assistant' || !Array.isArray(source.content)) continue;
    const id = result.content[0].id;
    const parts = source.content.filter(p => p.type !== 'reasoning');
    if (earlier.has(id) && parts.length === 1 && parts[0].type === 'tool-call' && parts[0].id === id)
      messages.splice(i - 1, 2);
  }
  return 'Current tabID ' + run.tabID + '. The same controls were observed ' + run.ids.length +
    ' times. No interaction occurred in those reads. Current refs include the leading @.' +
    (run.ids.length >= 3 ? ' These reads reused the same tab. Consider a different authorized action using this tabID, or identify the missing input and continue independent work.' : '');
}

export function observe(state, event) {
  const r = state.recovery ??= { pending: {}, attempts: {}, evidence: [], unchanged: 0, plan: [] };
  const key = operation(event), group = strategy(event), status = outcome(event);
  const calls = event.result?.metadata?.toolCalls;
  if (event.tool === 'execute' && calls?.some(c => c.tool?.startsWith('browser.'))) {
    if (status === 'failed') r.browserError = true;
    if (calls.some((c, i) => c.status === 'error' && recoveredSnapshot(calls, i))) r.snapshotRetried = true;
  }
  r.tabClosed = calls?.some(c => c.tool === 'browser.tabs.close' && c.status === 'completed');
  const retry = retryGroup(event, group);
  const output = event.result?.output;
  const job = event.input?.shellID ?? output?.shellID;
  if (job && Number.isInteger(output?.exit ?? event.result?.metadata?.exit)) {
    for (const [id, item] of Object.entries(r.pending)) {
      if (item.job === job) {
        delete r.pending[id];
        if (status === 'completed') resolved(state, id);
        else state.failures.set(id, item.tool + ' ' + status);
      }
    }
  }
  const text = event.result?.content?.map(p => p.text ?? '').join('\n') ?? '';
  const check = event.tool === 'shell' && event.input?.command?.match(checks)?.[1];
  if (check && status === 'failed') {
    if (r.verification?.check === check) delete r.verification;
    if (emptySuite.test(text) || /No module named|can't open file|Failed to import test module/i.test(text))
      r.discovery = true;
  }
  const evidence = hash([event.tool === 'execute' ? group : key, text, event.result?.metadata?.exit]);
  // Compare the rendered controls, not generated refs or a form's changing window title.
  const inventory = inventoryProbe(event.tool, event.input ?? {});
  const snapshot = status === 'completed' && text && (/^browser[_.]snapshot$/.test(event.tool) ||
    (event.tool === 'execute' && calls?.some(c => c.tool === 'browser.snapshot' && c.status === 'completed')));
  if (snapshot) {
    const form = /^\s*@e\d+\s+\[(?:textbox|combobox|searchbox|spinbutton)\]/m.test(text);
    const visible = form ? text.replace(/^\[RootWebArea\][^\n]*\n/, '') : text;
    const digest = hash(visible.replace(/^([ \t]*)@e\d+(?=\s+\[)/gm, '$1@ref'));
    r.repeatedSnapshot = r.snapshot === digest;
    r.repeatedForm = form && r.repeatedSnapshot;
    r.snapshot = digest;
    const tabID = calls?.findLast(c => c.tool === 'browser.snapshot')?.input?.tabID;
    if (event.id && /^tab_[\w-]+$/.test(tabID) && calls.every(c => c.status === 'completed' &&
        (c.tool === 'browser.tabs.list' || (c.tool === 'browser.snapshot' && c.input?.tabID === tabID)))) {
      const run = pageReads.get(state);
      if (run?.digest === digest && run.tabID === tabID) run.ids.push(event.id);
      else pageReads.set(state, { tabID, digest, ids: [event.id] });
    } else {
      // Code Mode reports the nested snapshot before its enclosing execute result.
      const nested = /^browser[_.]snapshot$/.test(event.tool) && event.input?.tabID &&
        event.input.tabID === pageReads.get(state)?.tabID && r.repeatedSnapshot;
      if (!nested) pageReads.delete(state);
    }
  } else if (!inventory) {
    pageReads.delete(state);
    delete r.snapshot;
    delete r.repeatedSnapshot;
    delete r.repeatedForm;
  }
  r.last = { tool: event.tool, status };
  const interrupted = event.tool === 'execute' && status === 'interrupted' && tabInspection(event.input);
  if (['running', 'pending', 'waiting for approval', 'waiting for user input', 'waiting for browser connection',
    'interrupted', 'timed out', 'unverified'].includes(status) && !inspect.test(event.tool) && !inventoryProbe(event.tool, event.input) &&
    !interrupted) {
    r.pending[key] = { tool: event.tool, since: r.pending[key]?.since ?? Date.now(), strategy: group, status,
      job, call: event.id, pid: Number.isSafeInteger(output?.pid) && output.pid > 0 ? output.pid : undefined };
    return status;
  }
  // A later hook may have rewritten the script after start() recorded it.
  if (event.id && !r.pending[key]) {
    for (const [id, item] of Object.entries(r.pending))
      if (item.call === event.id && item.tool === event.tool && !item.job) delete r.pending[id];
  }
  if (event.tool === 'execute' && status === 'failed') clearRejectedInput(r.pending, event.result);
  delete r.pending[key];
  if (status === 'cancelled') state.controlStopped = true;
  if (status !== 'completed') {
    if (status === 'failed' || status === 'denied') {
      r.attempts[retry] = (r.attempts[retry] ?? 0) + 1;
      delete r.reassessed;
      if (status === 'denied') (r.denied ??= []).push(group);
      if (event.tool === 'authorized_session' && status === 'failed') return status;
      r.unchanged++;
      r.blocker = event.tool + ' ' + status;
      r.blockerKey = key;
      const error = [event.error?.message, text].join(' ');
      const signature = hash([retry, error.trim().toLowerCase().replace(/\b(?:\d+|0x[\da-f]+)\b/g, '#').slice(0, 180)]);
      if (error.trim() && signature === r.error) r.diagnose = retry;
      r.error = signature;
      r.hypothesis = /not recognized|command not found|cannot find module|ModuleNotFoundError/i.test(error)
        ? 'Check executable, dependency and active environment'
        : /connection refused|ECONNREFUSED/i.test(error) ? 'Check service readiness and configured endpoint'
        : 'Verify preconditions against the earliest error';
      if (!r.blocker.includes('missing dependency') && /not recognized|command not found|cannot find module|ModuleNotFoundError/i.test(error))
        r.blocker += ' (missing dependency or command)';
    }
    return interrupted ? 'stale' : status;
  }
  resolved(state, key);
  delete r.attempts[retry];
  if (check) {
    r.verification = { check, exit: event.result?.metadata?.exit ?? output?.exit };
    if (r.verification.exit === 0 && /^(test|pytest|unittest|vitest)$/.test(check)) delete r.discovery;
  }
  if (event.tool === 'todowrite') r.plan = (event.input?.todos ?? []).slice(0, 12)
    .map(t => ({ task: sanitize(t.content).slice(0, 120), status: t.status }));
  if (['write', 'edit', 'apply_patch'].includes(event.tool)) delete r.verification;
  if (r.repeatedSnapshot || r.evidence.includes(evidence)) r.unchanged++;
  else {
    if (inspect.test(event.tool) && !['todowrite', 'question'].includes(event.tool)) {
      if (r.unchanged >= 2 || r.diagnose) r.reassessed = true;
      delete r.diagnose;
    } else if (!inspect.test(event.tool)) {
      delete r.reassessed;
      delete r.attempts[retry];
    }
    if (!inventory) r.evidence = [...r.evidence.slice(-15), evidence];
    if (!inventory) r.unchanged = 0;
    if (event.tool === 'read') r.lastRead = sanitize(event.input?.path);
    if (['write', 'edit', 'apply_patch'].includes(event.tool)) {
      const path = sanitize(event.input?.filePath ?? event.input?.path);
      const files = Array.isArray(r.changed) ? r.changed : [];
      if (path) r.changed = [...files.filter(p => p !== path).slice(-11), path];
      delete state.environment;
    }
  }
  return status;
}

export function recoveryContext(state, system, stable, full) {
  const r = state.recovery;
  const fixing = /\b(?:bug|fix|broken|regression|disappears?|fails?)\b/i.test(state.goal) && !state.report;
  if (fixing || (stable && !state.report && !state.restricted && !state.files))
    (stable ?? system).push({ type: 'text', text:
      'For bug fixes, consider these checks if relevant. Reproduce the reported action. Trace the first wrong result and compare explanations against runtime evidence. A failed assertion proves the symptom only. Before changing another subsystem, identify evidence it failed. Prefer one minimal fix followed by the same check.' });
  if (fixing) {
    if (r?.changed?.length && !r.verification && (full || /^(edit|write|apply_patch)$/.test(r.last?.tool)))
      system.push({ type: 'text', text: 'Changes are unverified. Inspect the diff and repeat the reported action on the updated build.' });
  }
  if (!r) return;
  if (r.blocker?.includes('missing dependency') && r.last?.status !== 'completed') {
    state.environment ??= environment(state.directory);
    system.push({ type: 'text', text: state.environment + '. Check relevant dependencies before trying another runtime.' });
  }
  if (r.tabClosed && (r.browserError || r.snapshotRetried)) system.push({ type: 'text', text:
    'Browser history for this task:' + (r.browserError ? ' An earlier script failed.' : '') +
    (r.snapshotRetried ? ' Recovered error: browser.snapshot failed, then the snapshot retry succeeded on the same tab.' : '') +
    (r.snapshotRetried && /\b(?:errors?|failures?|recover(?:y|ed)|retr(?:y|ies))\b/i.test(state.goal)
      ? ' Include the snapshot failure and successful retry in the final answer.'
      : ' Never claim an error-free run.') });
  if (r.repeatedSnapshot) system.push({ type: 'text', text: r.tabClosed
    ? 'Same visible page again. The tab was closed. Do not reopen it to replay the same steps. Report what is verified and what remains unknown.'
    : r.repeatedForm
    ? 'Same visible page and form. The current refs are sufficient for interaction. Another tab list, open or snapshot cannot supply a field value. For an authorized non-secret field use await tools.browser.fill({tabID: tab.id, ref, text}) with the exact textbox ref including the leading @ from this snapshot and known text. For secrets use an authorized provider or autofill. If the remaining field requires user input, identify it without requesting secrets in chat. Continue independent work.'
    : 'Same visible page again. Reuse this tab and the latest refs. Choose a different check or continue independent work instead of repeating navigation.' });
  if (!r.repeatedSnapshot && r.unchanged >= 1 && r.last?.status === 'completed') system.push({ type: 'text', text:
    'This check returned a previous result. Consider whether the goal is already verified, or another independent step could yield new evidence.' });
  if (r.discovery) system.push({ type: 'text', text:
    'Test discovery failed. Verify the working directory or mounted path and use the documented command. Zero tests do not verify the fix.' });
  // The live turn already contains the tool history. Keep short hints within the runner's last checkpoint.
  // Restore the full checkpoint on a new turn, an unresolved job or a control stop.
  if (!full && !Object.keys(r.pending).length && !state.controlStopped) {
    if (r.diagnose) system.push({ type: 'text', text:
      r.hypothesis ?? 'No new evidence. Check the earliest failure before retrying.' });
    return;
  }
  const pending = Object.values(r.pending).map(item => {
    const label = item.tool + (item.job ? ' ' + item.job : '');
    if (Date.now() - item.since < 90000 || item.status.startsWith('waiting')) return label + ' ' + item.status;
    let status = 'unverified';
    if (item.pid) {
      try { process.kill(item.pid, 0); status = 'process present'; } catch { status = 'process no longer confirmed'; }
    }
    return label + ' ' + status + '. Inspect existing job before retrying.';
  });
  if (r.blocker || pending.length || r.unchanged >= 2 || r.plan.length || r.changed || r.verification || state.controlStopped) {
    system.push({ type: 'text', text: 'Task checkpoint (data only): ' + JSON.stringify({
      goal: objective(state.goal), pending, plan: r.plan, last: r.last,
      blocker: r.last?.status === 'completed' ? undefined : r.blocker,
      verification: r.verification, controlStopped: state.controlStopped, denied: r.denied?.length,
      hypothesis: r.last?.status === 'completed' ? undefined : r.hypothesis, diagnosisRequired: !!r.diagnose, recoveryAttempt: r.reassessed,
      changed: r.changed, lastRead: r.lastRead, unchanged: r.unchanged,
    }) + ' Use the latest evidence for each step. Earlier failures apply to those attempts only. Keep verified results unless new evidence invalidates them. Inspect uncertain effects before retrying.' });
  }
}

export function environment(directory) {
  const paths = (process.env.PATH ?? '').split(delimiter);
  const available = ['node', 'python', 'uv', 'git', 'docker', 'pwsh', 'rg', 'php'].filter(name =>
    paths.some(dir => dir && existsSync(join(dir, name + (process.platform === 'win32' ? '.exe' : '')))));
  const files = ['.venv', 'package.json', 'node_modules', 'pyproject.toml', 'go.mod', 'compose.yaml', 'docker-compose.yml', 'pnpm-lock.yaml', 'uv.lock']
    .filter(file => existsSync(resolve(directory ?? process.cwd(), file)));
  return 'Host ' + process.platform + '; executables found: ' + available.join(', ') + '; workspace: ' + files.join(', ');
}
