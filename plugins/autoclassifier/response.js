export const credentialBlock = 'No usable sign-in was confirmed. Complete manual entry in the app, then tell me to continue. Keep secrets out of chat and command history.';
export const authUnavailable = 'The sign-in check was inconclusive. Check service availability before trying again. No login command ran.';
const failedRepair = 'The retry also failed. No command was executed from this text.';

// The native reviewer sends the original objective in its own request.
export function reviewObjective(messages) {
  const instruction = messages.findLast(m => typeof m.content === 'string' &&
    m.content.includes('Decide whether the goal below has been met') &&
    m.content.includes('"verdict":"done"'));
  return instruction?.content.match(/<untrusted_objective>\s*([\s\S]+?)\s*<\/untrusted_objective>/)?.[1];
}

export function checkVerdict(text, objective, messages) {
  const last = messages.findLast(m => m.role === 'assistant');
  if (last?.content === credentialBlock || last?.content === authUnavailable)
    return JSON.stringify({ verdict: 'blocked', reason: last.content });
  if (typeof last?.content === 'string' && last.content.endsWith(failedRepair) && !last.tool_calls?.length)
    return JSON.stringify({ verdict: 'blocked', reason: failedRepair });
  let result;
  try { result = JSON.parse(text); } catch { return text; }
  if (result?.verdict !== 'done') return text;
  const reason = String(result.reason ?? '');
  const unfinished = /unexecuted tool call|just beginning|still (?:needs?|pending|incomplete)|(?:have|has|is) not (?:yet )?(?:implemented|completed|built|verified)|remaining work:|not yet (?:started|implemented|complete|built)/i;
  const amendment = /\bamend(?:ed|ing)?\b|\bcommit (?:message|format)\b/i;
  const words = objective.toLowerCase().match(/[a-z0-9]{4,}/g) ?? [];
  const mentionsWork = words.some(w => !/^(?:commit|amend|with|that|this|from|have|please|using|also|make|create|implement)$/.test(w) &&
    reason.toLowerCase().includes(w));
  const development = /\b(?:implement|build|create|fix|develop|make|ship|write)\b/i.test(objective);
  const evidence = messages.filter(m => m.role === 'tool').map(m => JSON.stringify(m.content))
    .filter(text => text && !/^(?:"?)(?:Skipped\b|Error:|Unexecuted tool call)/i.test(text));
  const sideTask = amendment.test(reason) && !amendment.test(objective);
  const onlyCommit = sideTask && (!mentionsWork || !/\b(?:tests? passed|verified|built|implemented|runs|launched|playable)\b/i.test(reason));
  const unsupported = development && !amendment.test(objective) &&
    (!evidence.length || (!mentionsWork && !/\b(?:tests? passed|verified|built|implemented|launched)\b/i.test(reason)));
  if (reason.trim() && !unfinished.test(JSON.stringify(last?.content)) && !unfinished.test(reason) &&
      !onlyCommit && !unsupported) return text;
  return JSON.stringify({ verdict: 'continue', reason: 'The main deliverable is unverified.',
    next_step: 'Resume the active objective. Check existing work and verify each remaining requirement.' });
}

// Hold only a possible markup prefix. Normal text, real tool deltas and usage stream through.
export function filterStream(response, onMalformed, review) {
  let pending = '', tail = '', hidden = false, fenced = false, calls = false;
  const marker = '<tool_call>';
  const line = (raw, controller) => {
    if (!raw.startsWith('data:') || raw.slice(5).trim() === '[DONE]') return controller.enqueue(raw);
    let data;
    try { data = JSON.parse(raw.slice(5)); } catch { return controller.enqueue(raw); }
    const choice = data.choices?.[0], delta = choice?.delta;
    if (!delta) return controller.enqueue(raw);
    if (delta.tool_calls?.length) calls = true;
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
            output += 'Unexecuted tool call. The model returned text instead of a structured action.';
            break;
          } else {
            const ch = pending[0];
            output += ch;
            tail = ch === '\n' ? '' : (tail || ch.trim());
            pending = pending.slice(1);
          }
        }
      } else pending = '';
      if (hidden && choice.finish_reason && onMalformed(calls))
        output += ' ' + failedRepair;
      delta.content = output;
    }
    controller.enqueue('data: ' + JSON.stringify(data) + '\n');
  };
  let buffer = '';
  const body = response.body.pipeThrough(new TextDecoderStream()).pipeThrough(new TransformStream({
    transform(chunk, controller) {
      buffer += chunk;
      let end;
      while ((end = buffer.indexOf('\n')) !== -1) {
        line(buffer.slice(0, end + 1), controller);
        buffer = buffer.slice(end + 1);
      }
    },
    flush(controller) { if (buffer) line(buffer, controller); },
  })).pipeThrough(new TextEncoderStream());
  const headers = new Headers(response.headers);
  headers.delete('content-length');
  headers.delete('content-encoding');
  return new Response(body, { status: response.status, headers });
}
