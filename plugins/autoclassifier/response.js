/**
 * Summary: Check review verdicts and prepare tool calls for the next turn.
 * Description: Check the proposed verdict against the objective and message history. Prepare calls for recovery and identify notices emitted by the host.
 * Name: response.js
 * Component: OpenCode
 * Maintainer: HomeLab
 * Execution: Imported module
 * Trigger: autoclassifier plugin hooks
 * Parameters: checkVerdict(text, objective, messages) and prepareCalls(calls, recover) require the caller to supply the review context.
 * Dependencies: OpenCode and the local JavaScript runtime
 * Permissions: Current user with access to the managed workspace
 * Inputs: Model response, tool calls and reviewer verdict
 * Outputs: Filtered response and validated calls
 * Logging: Caller diagnostics and errors
 * ExitCodes: Module errors propagate to the host
 * SideEffects: Transforms the response stream and pending actions.
 * Recovery: Inspect the last accepted response before resuming.
 * Example: formatNotice('Review complete')
 */
import { delayPrefix } from './recovery.js';
import { placeholder, masked } from './session-auth.js';

export const continueAuth = 'The credential proposal did not run. A display mask is not a credential. Re-reading the same page cannot resolve it. Consider an authorized native provider if available or continue independent work. Do not reconstruct tokens, use signing keys or retry the same request.';
export const timerHint = 'Code Mode has no timers. Do not use setTimeout, setInterval or sleep. Check existing tabs, reuse matching IDs and verify readiness with a separate snapshot. No part of the rejected script ran.';

export const browserRefHint = 'Built-in browser.fill and browser.click require tabID and the exact ref including the leading @ from the latest snapshot of that tab. CSS selectors are invalid for these actions. Never guess refs. If needed, inspect the tab first. No part of the rejected script ran.';

export const cssHint = 'querySelector requires standard CSS. Use a fresh snapshot and element refs, or inspect textContent on matching elements. No part of the rejected script ran.';

function codeIssue(code) {
  // Do not mistake quoted page code or comments for Code Mode calls.
  const source = code.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\/\/[^\n]*|\/\*[\s\S]*?\*\//g,
    token => token === '"selector"' || token === "'selector'" ? 'selector' : ' ');
  if (/\btools\.browser\.evaluate\s*\(/.test(source) && /\bquerySelector(?:All)?\s*\(\s*['"][^'"\n]*:contains\(/i.test(code)) return 'browser-css';
  if (/\btools\.browser\.(?:fill|click)\s*\(\s*\{[^{}]*?\bselector\s*:/.test(source)) return 'browser-ref';
  if (/(?:^|[^\w$.])(?:setTimeout|setInterval|sleep)\s*\(/.test(source)) return 'timer';
}

function windowsCommand(command) {
  const prefix = command.match(delayPrefix)?.[0] ?? '';
  const cmd = command.slice(prefix.length);
  // PowerShell 5.1 treats merged stderr as failure even when Docker exited zero.
  const logs = /^(docker(?:\.exe)? logs [\w][\w.-]* 2>&1) \| (?:Select-String (?:-Pattern )?("[^"\r\n$\x60]+"|'[^'\r\n]+') \| )?Select-Object -Last (\d+)$/i.exec(cmd);
  if (logs) {
    const filter = logs[2] ? 'Select-String -ErrorAction Stop -Pattern ' + logs[2] + ' | ' : '';
    return prefix + 'try { ' + logs[1] + ' | ForEach-Object { $_.ToString() } | ' + filter +
      'Select-Object -ErrorAction Stop -Last ' + logs[3] + ' } catch { throw }; exit $LASTEXITCODE';
  }
  // Only native curl syntax. Leave Invoke-WebRequest parameters alone.
  return prefix + cmd.replace(/^curl(?= +-(?:[sSfLkIi]+|-(?:silent|fail|head|location)) +)/i, 'curl.exe')
    .replace(/^(curl\.exe +-[sSfLkIi]+ +-o +)\/dev\/null(?= +)/i, '$1NUL');
}

// The UI records model calls before execute.before. Validate complete arguments
// here, including values split across multiple streaming chunks.
function prepareCall(call) {
  const fn = call.function;
  if (!fn?.name || typeof fn.arguments !== 'string') return 'format';
  let input;
  try { input = JSON.parse(fn.arguments); } catch {
    return masked.test(fn.arguments) ? 'auth' : 'format';
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) return 'format';
  const cmd = fn.name === 'shell' && input?.command;
  const inlineSecret = typeof cmd === 'string' && /\bcurl(?:\.exe)?\b/i.test(cmd) &&
    /(?:["'](?:password|token|secret|api[_-]?key)["']\s*:\s*["'][^"']+|\bAuthorization:\s*(?:Bearer|Basic)\s+\S+)/i.test(cmd.replaceAll('\\"', '"'));
  if (inlineSecret || placeholder(fn.name, input)) return 'auth';
  if (fn.name === 'execute' && typeof input.code === 'string') return codeIssue(input.code);
  if (typeof cmd === 'string') {
    // Translate only a terminal, simple, case-insensitive grep pipeline.
    const native = windowsCommand(cmd).replace(/\|\s*grep\s+-i\s+(['"])([\w .-]+(?:\\\|[\w .-]+)*)\1\s*$/i,
      (_, quote, pattern) => "| Select-String -Pattern '" + pattern.replaceAll('\\|', '|') + "'");
    if (native !== cmd) fn.arguments = JSON.stringify({ ...input, command: native });
  }
}

export function prepareCalls(calls, recover) {
  let reason;
  const safe = calls.filter(call => {
    const issue = prepareCall(call);
    if (issue) reason = issue;
    return !issue;
  });
  if (safe.length === calls.length) return safe;
  const probe = recover?.(safe.length === 0, reason);
  if (!safe.length && probe) {
    const { id, index, type } = calls[0];
    return [{ id, index, type, function: { name: probe, arguments: '{}' } }];
  }
  safe.forEach((call, index) => { if (call.index != null) call.index = index; });
  return safe;
}

const unexecutedAuth = 'The proposed credential request did not run.';
const oldNoAction = 'No action ran. The model did not return a valid tool call.';
export const noAction = 'The latest tool call was invalid and did not run.';
export const repairTimeout = 'The local model timed out while correcting the latest tool call. That call did not run.';
export const repairUnavailable = 'The local model could not complete the tool correction. That call did not run.';
const oldError = 'Unexecuted tool call. The model returned text instead of a structured action.';
const oldRetry = 'The retry also failed. No command was executed from this text.';
const oldSteer = 'Tool syntax appeared in ordinary text. Inspect the previous tool results. If there is no matching execution or pending job, use the proper structured tool once. Never repeat a completed action.';
export const resumeWork = 'The requested change is still incomplete after a tool error. Check the current state and earlier effects. Take a different authorized step now, then verify each requested outcome. Do not repeat completed actions or bypass restrictions. If blocked, identify the specific missing prerequisite.';

export function formatNotice(text) {
  return [noAction, oldNoAction, repairTimeout, repairUnavailable, unexecutedAuth, oldError, oldError + ' ' + oldRetry].includes(text);
}

// Only the outgoing model view changes. Keep stored results, user text and tool arguments intact.
function withoutDisplayMasks(text) {
  if (typeof text !== 'string' || !masked.test(text)) return text;
  const lines = text.split(/\r?\n/).filter(line => !masked.test(line));
  return [...lines, 'Private lines omitted from this copy. No credential value can be inferred from the omission.'].join('\n');
}

export function modelHistory(messages) {
  // Interrupted streams can leave repeated thinking blocks and later verbatim echoes.
  // Exclude only matching assistant prose from model input, preserving every real action.
  const loops = new Set();
  const view = messages.filter(message => keepContextMessage(message, loops));
  const latestUser = view.findLastIndex(message => message.role === 'user');
  let recovering = false;
  return view.map((message, index) => {
    if (message.role === 'user') {
      recovering = message.content?.length === 1 && message.content[0].text === resumeWork;
      if (index < latestUser && recovering) return null;
    }
    if (!['assistant', 'tool'].includes(message.role) || !Array.isArray(message.content)) return message;
    const interrupted = message.role === 'assistant' && message.content.some(part =>
      part.type === 'tool-call' && part.name === 'tool_feedback' && ['reasoning-loop', 'rethink'].includes(part.input?.id));
    // Rewriting earlier tool calls on a steer invalidates the runner's cached prompt prefix.
    const stale = index < latestUser && message.role === 'assistant' &&
      (recovering || !message.content.some(part => part.type === 'tool-call'));
    const parts = interrupted || stale
      ? message.content.filter(part => part.type !== 'reasoning') : message.content;
    if (!parts.length && message.content.length) return null;
    const content = parts.map(part => {
      if (part.type === 'text' || part.type === 'reasoning') {
        const text = withoutDisplayMasks(part.text);
        return text === part.text ? part : { ...part, text };
      }
      const result = part.result;
      if (!result) return part;
      let value = result.value;
      if (typeof value === 'string') value = withoutDisplayMasks(value);
      else if (result.type === 'content' && Array.isArray(value)) {
        value = value.map(item => item.type === 'text' && masked.test(item.text)
          ? { ...item, text: withoutDisplayMasks(item.text) } : item);
      } else if (result.type === 'error' && masked.test(value?.error?.message)) {
        value = { ...value, error: { ...value.error, message: withoutDisplayMasks(value.error.message) } };
      }
      return value === result.value ? part : { ...part, result: { ...result, value } };
    });
    return content.length !== message.content.length || content.some((part, i) => part !== message.content[i]) ? { ...message, content } : message;
  }).filter(Boolean);
}

function keepContextMessage(message, loops) {
  const parts = message.content;
  if (!Array.isArray(parts) || !parts.length || parts.some(p => p.type !== 'text' && p.type !== 'reasoning')) return true;
  const text = parts.filter(p => p.type === 'text').map(p => p.text).join('').trim();
  if (message.role !== 'assistant') return message.role !== 'user' || (text !== oldSteer && text !== continueAuth);
  if (formatNotice(text) || loops.has(text)) return false;
  if (!text.includes('</think>') || /^\s*(?:\x60{3}|~~~)/m.test(text)) return true;
  const blocks = text.split('</think>').map(part => part.trim());
  const tail = blocks.pop();
  const first = blocks[0];
  if (blocks.length < 2 || first.length < 360 || !blocks.every(block => block === first)) return true;
  loops.add(first);
  return !first.startsWith(tail);
}

// The native reviewer sends the original objective in its own request.
export function reviewObjective(messages) {
  const instruction = messages.findLast(m => typeof m.content === 'string' &&
    m.content.includes('Decide whether the goal below has been met') &&
    m.content.includes('"verdict":"done"'));
  return instruction?.content.match(/<untrusted_objective>\s*([\s\S]+?)\s*<\/untrusted_objective>/)?.[1];
}

function assistantProse(text) {
  return typeof text === 'string' ? text.replace(/```[\s\S]*?```|`[^`\n]*`|^\s*>.*$/gm, '').replace(/\*\*/g, '') : '';
}

export function announcesUac(text) {
  const prose = assistantProse(text);
  return /\bUAC\b/i.test(prose) &&
    (/\b(?:launching|starting|running)\b[^.?!\n]{0,80}\b(?:now|elevated)\b/i.test(prose) ||
     /\bUAC (?:prompt|dialog) (?:will|should) (?:appear|pop up)\b/i.test(prose));
}

export function needsUser(text) {
  const prose = assistantProse(text);
  return /\b(?:please\s+(?:approve|accept|confirm|allow|choose|select|provide|enter|sign in|log in|click|open|complete|reply|tell me|let me know)|(?:i|we) need (?:you to|your (?:help|input|approval|decision|confirmation))|waiting for (?:you|your (?:input|approval|reply|confirmation))|paused for your reply)\b/i.test(prose) ||
    /\b(?:approve|accept|confirm|allow) (?:the |this )?(?:UAC|elevation|consent)\b/i.test(prose) ||
    /\b(?:(?:can|could|would|will) you|(?:should|may|shall) I|do you (?:want|prefer|see)|which .{0,60} should I)\b[^?\n]*\?/i.test(prose) ||
    /\?\s*$/.test(prose);
}

export function checkVerdict(text, objective, messages) {
  const last = messages.findLast(m => m.role === 'assistant');
  const reply = Array.isArray(last?.content) ? last.content.filter(p => p.type === 'text').map(p => p.text).join('\n') : last?.content;
  if (!last?.tool_calls?.length && needsUser(reply))
    return JSON.stringify({ verdict: 'blocked', reason: 'Waiting for the user to respond.' });
  let result;
  try { result = JSON.parse(text); } catch { return text; }
  if (result?.verdict !== 'done') return text;
  if (formatNotice(last?.content) && !last.tool_calls?.length)
    return JSON.stringify({ verdict: 'continue', reason: 'The last action is unverified. Check prior results before proceeding.' });
  const reason = String(result.reason ?? '');
  const unfinished = /unexecuted tool call|just beginning|still (?:needs?|pending|incomplete)|(?:have|has|is) not (?:yet )?(?:implemented|completed|built|verified)|remaining work:(?![\s*_]*(?:none|nothing|0|n\/a)\b)|not yet (?:started|implemented|complete|built)/i;
  const amendment = /\bamend(?:ed|ing)?\b|\bcommit (?:message|format)\b/i;
  const words = objective.toLowerCase().match(/[a-z0-9]{4,}/g) ?? [];
  const mentionsWork = words.some(w => !/^(?:commit|amend|with|that|this|from|have|please|using|also|make|create|implement)$/.test(w) &&
    reason.toLowerCase().includes(w));
  const development = /\b(?:implement|build|create|fix|develop|make|ship|write)\b/i.test(objective);
  const evidence = messages.filter(m => m.role === 'tool').map(m => JSON.stringify(m.content))
    .filter(text => text && !/^(?:"?)(?:Skipped\b|Error:|Unexecuted tool call)/i.test(text));
  if (/^(?:please\s+)?(?:sign[ -]?in(?:to)?|log[ -]?in(?:to)?|authenticate)\b/i.test(objective.trim())) {
    const latest = evidence.at(-1) ?? '';
    const lastTool = messages.findLast(m => m.role === 'tool');
    const probe = lastTool?.name === 'browse_status' || (lastTool?.tool_call_id &&
      messages.some(m => m.role === 'assistant' && m.tool_calls?.some(c =>
        c.id === lastTool.tool_call_id && c.function?.name === 'browse_status')));
    if (probe) return JSON.stringify({ verdict: 'continue', reason: 'Browser connectivity does not verify account access.' });
    if (!latest || /Session [\w.-]+ (?:missing|expired|interaction_required|unavailable)\b/.test(latest))
      return JSON.stringify({ verdict: 'blocked', reason: 'No verified session for the requested sign-in.' });
  }
  const sideTask = amendment.test(reason) && !amendment.test(objective);
  const onlyCommit = sideTask && (!mentionsWork || !/\b(?:tests? passed|verified|built|implemented|runs|launched|playable)\b/i.test(reason));
  const unsupported = development && !amendment.test(objective) &&
    (!evidence.length || (!mentionsWork && !/\b(?:tests? passed|verified|built|implemented|launched)\b/i.test(reason)));
  if (reason.trim() && !unfinished.test(reply) && !unfinished.test(reason) &&
      !onlyCommit && !unsupported) return text;
  return JSON.stringify({ verdict: 'continue', reason: 'The main deliverable is unverified.',
    next_step: 'Resume the active objective. Check existing work and verify each remaining requirement.' });
}

// Regenerate from the original request. Never parse assistant prose into commands.
export async function retryStructured(request, body, hint) {
  const messages = hint ? [...body.messages, { role: 'user', content: hint }] : body.messages;
  // Regeneration includes the entire original context. Cold prefills can exceed a minute.
  const reply = await fetch(request.url, {
    method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.any([request.signal, AbortSignal.timeout(240000)]),
    body: JSON.stringify({ ...body, messages, stream: false, stream_options: undefined,
      tool_choice: 'auto', parallel_tool_calls: false }),
  });
  if (!reply.ok) return { content: repairUnavailable };
  const choice = (await reply.json()).choices?.[0];
  const calls = choice?.message?.tool_calls;
  if (choice?.finish_reason === 'stop' && !calls?.length) {
    const text = choice.message?.content;
    if (typeof text === 'string' && text.trim() && !text.includes('<tool_call>')) return { content: text };
    return;
  }
  if (choice?.finish_reason !== 'tool_calls' || calls?.length !== 1) return;
  const [call] = calls;
  const fn = call.function;
  if (!fn?.name || call.type !== 'function' || typeof fn.arguments !== 'string') return;
  const args = JSON.parse(fn.arguments);
  if (!args || typeof args !== 'object' || Array.isArray(args)) return;
  if (fn.name === 'tool_feedback') return;
  if (!call.id || !body.tools.some(t => t.function?.name === fn.name)) return;
  return { call: { ...call, index: 0 } };
}

// Compare short runs of complete sentences. Keep identifiers, negation and
// numbers so a new observation can distinguish otherwise similar reasoning.
const filler = new Set(('a an the i me my we our this that it its of for from by on in at with to as during ' +
  'and or but so if is are was were be been do does did have has had will can could would should must need ' +
  'let maybe perhaps again once more out then now still just first').split(' '));
const concepts = new Map([
  'check verify inspect examine review checking verifying inspecting examining reviewing',
  'find determine identify figure discover', 'cause why reason', 'config configuration',
  'fail failed fails failure failing', 'error errors exception', 'run running execute executing',
  'result results output', 'use using utilize', 'try attempt retry',
].flatMap(group => {
  const words = group.split(' ');
  return words.map(word => [word, words[0]]);
}));

function repeatedIdea(sentences) {
  for (let width = 1; width <= 4 && width * 4 <= sentences.length; width++) {
    const recent = sentences.slice(-4 * width);
    if (recent.reduce((n, s) => n + s.length, 0) < 320) continue;
    const rounds = [];
    for (let i = 0; i < recent.length; i += width) {
      rounds.push(new Set(recent.slice(i, i + width).flatMap(s => s.terms)));
    }
    const latest = rounds.pop();
    if (latest.size < 5) continue;
    // Require high overlap with each previous round, not just the same topic.
    if (rounds.every(previous => {
      let shared = 0;
      for (const term of latest) if (previous.has(term)) shared++;
      return shared >= 0.8 * Math.max(previous.size, latest.size);
    }) && [...latest].every(term => rounds.some(previous => previous.has(term)))) return true;
  }
  return false;
}

function ideaMonitor() {
  const sentences = [];
  let pending = '';
  return text => {
    const parts = (pending + text).split(/(?<=[.!?])\s+|\n+/);
    pending = parts.pop();
    for (const part of parts) {
      if (!part.trim()) continue;
      const words = part.toLowerCase().match(/[<>=!]=+|[<>]|[\p{L}\p{N}_]+(?:[./:-][\p{L}\p{N}_]+)*/gu) ?? [];
      const terms = words.filter(word => !filler.has(word)).map(word => concepts.get(word) ?? word);
      sentences.push({ length: part.length, terms });
      if (sentences.length > 16) sentences.shift();
      if (repeatedIdea(sentences)) return true;
    }
    if (pending.length > 2048) {
      pending = '';
      sentences.length = 0;
    }
    return false;
  };
}

// Sample a bounded suffix independently of provider chunk boundaries. A matching
// anchor is only a candidate: require three full cycles and at least 512 characters.
function reasoningMonitor() {
  const paraphrase = ideaMonitor();
  let tail = '', remaining = 64;
  return text => {
    for (let offset = 0; offset < text.length;) {
      const count = Math.min(remaining, text.length - offset);
      tail += text.slice(offset, offset + count);
      offset += count;
      remaining -= count;
      if (remaining) continue;
      remaining = 64;
      if (paraphrase(tail.slice(-64))) return true;
      tail = tail.slice(-24576);
      const end = tail.length;
      if (end < 512) continue;
      const anchor = tail.slice(-64);
      for (let pos = end - 65; pos >= 0;) {
        const match = tail.lastIndexOf(anchor, pos);
        const period = end - 64 - match;
        const size = Math.max(512, 3 * period);
        if (match < 0 || size > end) break;
        if (tail.slice(-size, -period) === tail.slice(period - size)) return true;
        pos = match - 1;
      }
    }
    return false;
  };
}

// Planning paragraphs can alternate for several screens without ever becoming tool calls.
// Require complete repeated plans, retaining numbers and paths so new evidence breaks a cycle.
function planMonitor() {
  const plans = [];
  let block = '', previousBlock;
  let line = '', fenced = false;
  return chunk => {
    const lines = (line + chunk).split('\n');
    line = lines.pop();
    if (line.length > 4096) line = '…';
    for (const raw of lines) {
      const text = raw.trim();
      if (!text) continue;
      if (/^(?:\x60{3}|~~~)/.test(text)) fenced = !fenced;
      // Some models leak whole mixed prose/planning cycles into answer text.
      if (fenced || text.length > 4096) {
        block = '';
        previousBlock = undefined;
      } else if (text === '</think>') {
        if (block.length >= 360 && block === previousBlock) return true;
        previousBlock = block;
        block = '';
      } else {
        block = (block + text + '\n').slice(-8192);
      }
      const plan = text.replace(/^(?:(?:actually|wait|okay|ok),?\s+)+/i, '');
      if (fenced || text.length > 4096 || !/^(?:let me |i(?:'ll|’ll| will| should| need to| can try| have a better idea) )/i.test(plan)) {
        plans.length = 0;
        continue;
      }
      plans.push(plan.replace(/\s+/g, ' '));
      if (plans.length > 24) plans.shift();
      for (let width = 1; width * 2 <= plans.length; width++) {
        const rounds = width < 3 ? 3 : 2;
        if (plans.length < rounds * width) continue;
        const recent = plans.slice(-rounds * width);
        if (recent.join('').length >= 360 &&
            recent.slice(width).every((item, i) => item === recent[i])) return true;
      }
    }
    return false;
  };
}

export function progressText(content, calls, progress) {
  if (typeof content !== 'string' || calls[0]?.function?.name === 'question') return content;
  if (!progress.due) return null;
  const line = content.trim().split(/[\r\n]/, 1)[0].trim();
  const words = line.split(/\s+/);
  let text = line;
  if (words.length > 30) {
    const prefix = words.slice(0, 30).join(' ');
    text = prefix.match(/^.*[.!?](?=\s|$)/)?.[0] ?? prefix + '…';
  }
  return text && text !== progress.previous ? text : null;
}

export function filterStream(response, onMalformed, review, validate, onLoop, progress) {
  let monitor = onLoop && !review && reasoningMonitor(), ended = false;
  let plans = monitor && planMonitor();
  // Text can precede the first tool delta. Keep it until the validator accepts the batch.
  const holdText = !review && (progress || validate);
  validate ??= calls => ({ calls: prepareCalls(calls) });
  let held = '';
  let pending = '', tail = '', hidden = false, fenced = false, calls = false;
  const marker = '<tool_call>';
  const tools = new Map();
  let frame, visible = '';
  function emit(controller, delta) {
    controller.enqueue('data: ' + JSON.stringify({ ...frame, choices: [
      { index: 0, delta, finish_reason: null },
    ] }) + '\n\n');
  }
  async function flushTools(controller) {
    if (!tools.size) return;
    const { calls: tool_calls, content, discardText } = await validate([...tools.values()], visible);
    if (discardText) held = '';
    tools.clear();
    if (!tool_calls.length) return content || noAction;
    if (held) {
      const update = progress ? progressText(held, tool_calls, progress) : held;
      if (update) emit(controller, { content: update });
      held = '';
    }
    emit(controller, { tool_calls });
  }
  const line = async (raw, controller) => {
    if (!raw.startsWith('data:')) return controller.enqueue(raw);
    if (raw.slice(5).trim() === '[DONE]') {
      const notice = await flushTools(controller);
      if (held || notice) emit(controller, { content: held + (notice ?? '') });
      held = '';
      return controller.enqueue(raw);
    }
    let data;
    try { data = JSON.parse(raw.slice(5)); } catch { return controller.enqueue(raw); }
    const choice = data.choices?.[0], delta = choice?.delta;
    if (!delta) return controller.enqueue(raw);
    if (delta.tool_calls?.length || delta.function_call || data.choices.length !== 1 || choice.index > 0)
      plans = monitor = null;
    if (delta.content || choice.finish_reason) monitor = null;
    const thought = delta.reasoning_content || delta.reasoning;
    const cycle = plans && plans((delta.content || thought || '') + (choice.finish_reason ? '\n' : ''));
    if (cycle || (monitor && typeof thought === 'string' && monitor(thought))) {
      plans = monitor = null;
      const action = onLoop(cycle);
      if (action) {
        const steerOnIdle = action === 'steer';
        if (!steerOnIdle) {
          frame = data;
          tools.set(0, action);
          await flushTools(controller);
        }
        controller.enqueue('data: ' + JSON.stringify({ ...data, choices: [
          { index: 0, delta: steerOnIdle ? { content: '\n\nReassessing the repeated plan.' } : {},
            finish_reason: steerOnIdle ? 'stop' : 'tool_calls' },
        ] }) + '\n\ndata: [DONE]\n\n');
        ended = true;
        controller.terminate();
        return;
      }
    }
    if (delta.tool_calls?.length) {
      calls = true;
      frame = data;
      for (const part of delta.tool_calls) {
        const index = part.index ?? 0;
        const prior = tools.get(index);
        const fn = { ...prior?.function, ...part.function };
        fn.name ??= prior?.function?.name;
        fn.arguments = (prior?.function?.arguments ?? '') + (part.function?.arguments ?? '');
        tools.set(index, { ...prior, ...part, id: part.id ?? prior?.id, type: part.type ?? prior?.type, function: fn });
      }
      delete delta.tool_calls;
    }
    if (typeof delta.content === 'string') visible += delta.content;
    if (typeof delta.content === 'string' || choice.finish_reason) {
      pending += delta.content ?? '';
      let output = '';
      if (review) {
        if (choice.finish_reason) output = review(pending);
      } else if (!hidden) {
        while (pending) {
          if (!choice.finish_reason && (marker.startsWith(pending) || '~~~'.startsWith(pending) ||
              '\x60\x60\x60'.startsWith(pending)) && pending.length < marker.length) break;
          if (pending.startsWith('\x60\x60\x60') || pending.startsWith('~~~')) {
            fenced = !fenced;
            output += pending.slice(0, 3);
            pending = pending.slice(3);
          } else if (!fenced && pending.startsWith(marker) && !tail.trim()) {
            hidden = true;
            pending = '';
            break;
          } else {
            const ch = pending[0];
            output += ch;
            tail = ch === '\n' ? '' : (tail || ch.trim());
            pending = pending.slice(1);
          }
        }
      } else pending = '';
      if (holdText && output) {
        frame = data;
        held += output;
        output = '';
      }
      if (choice.finish_reason && tools.size) {
        const notice = await flushTools(controller);
        choice.finish_reason = notice ? 'stop' : 'tool_calls';
        if (notice) output += notice;
      }
      if (hidden && choice.finish_reason) {
        const repair = await onMalformed(calls);
        if (repair?.call) {
          frame = data;
          tools.set(0, repair.call);
          const notice = await flushTools(controller);
          choice.finish_reason = notice ? 'stop' : 'tool_calls';
          if (notice) output += notice;
        } else if (repair?.content) output += repair.content;
        else if (!calls) output += noAction;
      }
      if (choice.finish_reason && held) {
        emit(controller, { content: held });
        held = '';
      }
      delta.content = output;
    }
    controller.enqueue('data: ' + JSON.stringify(data) + '\n');
  };
  let buffer = '';
  const body = response.body.pipeThrough(new TextDecoderStream()).pipeThrough(new TransformStream({
    async transform(chunk, controller) {
      buffer += chunk;
      let end;
      while ((end = buffer.indexOf('\n')) !== -1) {
        await line(buffer.slice(0, end + 1), controller);
        if (ended) return;
        buffer = buffer.slice(end + 1);
      }
    },
    async flush(controller) {
      if (buffer) await line(buffer, controller);
      if (held && !tools.size) emit(controller, { content: held });
    },
  })).pipeThrough(new TextEncoderStream());
  const headers = new Headers(response.headers);
  headers.delete('content-length');
  headers.delete('content-encoding');
  return new Response(body, { status: response.status, headers });
}
