import { placeholder, masked } from './session-auth.js';

// The UI records model calls before execute.before. Validate complete arguments
// here, including values split across multiple streaming chunks.
function prepareCall(call) {
  const fn = call.function;
  if (!fn?.arguments) return;
  let input;
  try { input = JSON.parse(fn.arguments); } catch {
    if (!masked.test(fn.arguments)) return;
  }
  const cmd = fn.name === 'shell' && input?.command;
  const inlineSecret = typeof cmd === 'string' && /\bcurl(?:\.exe)?\b/i.test(cmd) &&
    /(?:["'](?:password|token|secret|api[_-]?key)["']\s*:\s*["'][^"']+|\bAuthorization:\s*(?:Bearer|Basic)\s+\S+)/i.test(cmd.replaceAll('\\"', '"'));
  if (!input || inlineSecret || placeholder(fn.name, input)) return false;
  if (typeof cmd === 'string') {
    // Translate only a terminal, simple, case-insensitive grep pipeline.
    const native = cmd.replace(/\|\s*grep\s+-i\s+(['"])([\w .-]+(?:\\\|[\w .-]+)*)\1\s*$/i,
      (_, quote, pattern) => "| Select-String -Pattern '" + pattern.replaceAll('\\|', '|') + "'");
    if (native !== cmd) fn.arguments = JSON.stringify({ ...input, command: native });
  }
}

export function prepareCalls(calls, recover) {
  const safe = calls.filter(call => prepareCall(call) !== false);
  if (safe.length === calls.length) return safe;
  const probe = recover?.(safe.length === 0);
  if (!safe.length && probe) {
    const { id, index, type } = calls[0];
    return [{ id, index, type, function: { name: probe, arguments: '{}' } }];
  }
  safe.forEach((call, index) => { if (call.index != null) call.index = index; });
  return safe;
}

export const unexecutedAuth = 'The proposed credential request did not run.';
const noAction = 'No action ran. The model did not return a valid tool call.';
const oldError = 'Unexecuted tool call. The model returned text instead of a structured action.';
const oldRetry = 'The retry also failed. No command was executed from this text.';
const oldSteer = 'Tool syntax appeared in ordinary text. Inspect the previous tool results. If there is no matching execution or pending job, use the proper structured tool once. Never repeat a completed action.';

function formatNotice(text) {
  return text === noAction || text === oldError || text === oldError + ' ' + oldRetry;
}

// Leave stored history, real tool results and mixed messages intact.
export function keepContextMessage(message) {
  const parts = message.content;
  if (!Array.isArray(parts) || !parts.length || parts.some(p => p.type !== 'text' && p.type !== 'reasoning')) return true;
  const text = parts.filter(p => p.type === 'text').map(p => p.text).join('').trim();
  if (message.role === 'assistant') return !formatNotice(text);
  return message.role !== 'user' || text !== oldSteer;
}

// The native reviewer sends the original objective in its own request.
export function reviewObjective(messages) {
  const instruction = messages.findLast(m => typeof m.content === 'string' &&
    m.content.includes('Decide whether the goal below has been met') &&
    m.content.includes('"verdict":"done"'));
  return instruction?.content.match(/<untrusted_objective>\s*([\s\S]+?)\s*<\/untrusted_objective>/)?.[1];
}

export function checkVerdict(text, objective, messages) {
  const last = messages.findLast(m => m.role === 'assistant');
  let result;
  try { result = JSON.parse(text); } catch { return text; }
  if (result?.verdict !== 'done') return text;
  if (formatNotice(last?.content) && !last.tool_calls?.length)
    return JSON.stringify({ verdict: 'continue', reason: 'The last action is unverified. Check prior results before proceeding.' });
  if (typeof last?.content === 'string' && last.content.endsWith(unexecutedAuth))
    return JSON.stringify({ verdict: 'blocked', reason: unexecutedAuth });
  const reason = String(result.reason ?? '');
  const unfinished = /unexecuted tool call|just beginning|still (?:needs?|pending|incomplete)|(?:have|has|is) not (?:yet )?(?:implemented|completed|built|verified)|remaining work:|not yet (?:started|implemented|complete|built)/i;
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
  if (reason.trim() && !unfinished.test(JSON.stringify(last?.content)) && !unfinished.test(reason) &&
      !onlyCommit && !unsupported) return text;
  return JSON.stringify({ verdict: 'continue', reason: 'The main deliverable is unverified.',
    next_step: 'Resume the active objective. Check existing work and verify each remaining requirement.' });
}

// Regenerate from the original request. Never parse assistant prose into commands.
export async function retryStructured(request, body) {
  const finish = 'respond_without_action';
  const tools = [...body.tools, { type: 'function', function: {
    name: finish, description: 'Reply without acting if no tool is needed, an action is uncertain or already ran, or more information is needed.',
    parameters: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false },
  } }];
  const reply = await fetch(request.url, {
    method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.any([request.signal, AbortSignal.timeout(60000)]),
    body: JSON.stringify({ ...body, stream: false, stream_options: undefined, tools,
      tool_choice: 'required', parallel_tool_calls: false }),
  });
  if (!reply.ok) return;
  const choice = (await reply.json()).choices?.[0];
  const calls = choice?.message?.tool_calls;
  if (choice?.finish_reason !== 'tool_calls' || calls?.length !== 1) return;
  const [call] = calls;
  const fn = call.function;
  if (!fn?.name || call.type !== 'function' || typeof fn.arguments !== 'string') return;
  const args = JSON.parse(fn.arguments);
  if (!args || typeof args !== 'object' || Array.isArray(args)) return;
  if (fn.name === finish) {
    if (typeof args.text === 'string' && args.text.trim() && !args.text.includes('<tool_call>')) return { content: args.text };
    return;
  }
  if (!call.id || !body.tools.some(t => t.function?.name === fn.name)) return;
  return { call: { ...call, index: 0 } };
}

// Stream text while assembling complete arguments before any tool reaches the UI.
export function filterStream(response, onMalformed, review, recover) {
  let pending = '', tail = '', hidden = false, fenced = false, calls = false;
  const marker = '<tool_call>';
  const tools = new Map();
  let frame;
  function flushTools(controller) {
    if (!tools.size) return;
    const tool_calls = prepareCalls([...tools.values()], recover);
    tools.clear();
    if (!tool_calls.length) return false;
    controller.enqueue('data: ' + JSON.stringify({ ...frame, choices: [
      { index: 0, delta: { tool_calls }, finish_reason: null },
    ] }) + '\n\n');
    return true;
  }
  const line = async (raw, controller) => {
    if (raw.startsWith('data:') && raw.slice(5).trim() === '[DONE]') flushTools(controller);
    if (!raw.startsWith('data:') || raw.slice(5).trim() === '[DONE]') return controller.enqueue(raw);
    let data;
    try { data = JSON.parse(raw.slice(5)); } catch { return controller.enqueue(raw); }
    const choice = data.choices?.[0], delta = choice?.delta;
    if (!delta) return controller.enqueue(raw);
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
    if (choice.finish_reason && flushTools(controller) === false) {
      choice.finish_reason = 'stop';
      delta.content = unexecutedAuth;
    }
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
      if (hidden && choice.finish_reason) {
        const repair = await onMalformed(calls);
        if (repair?.call) {
          frame = data;
          tools.set(0, repair.call);
          if (flushTools(controller)) choice.finish_reason = 'tool_calls';
          else {
            choice.finish_reason = 'stop';
            output += unexecutedAuth;
          }
        } else if (repair?.content) output += repair.content;
        else if (!calls) output += noAction;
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
        buffer = buffer.slice(end + 1);
      }
    },
    flush(controller) { if (buffer) return line(buffer, controller); },
  })).pipeThrough(new TextEncoderStream());
  const headers = new Headers(response.headers);
  headers.delete('content-length');
  headers.delete('content-encoding');
  return new Response(body, { status: response.status, headers });
}
