/**
 * Run an OpenCode session against the ACP fixture.
 *
 * Name: Invoke-AcpFixture.mjs
 * Component: OpenCode Acceptance
 * Maintainer: HomeLab
 * Execution: Manual
 * Trigger: Developer or acceptance runner
 * Dependencies: Node.js and the OpenCode workspace
 * Permissions: Local evaluator account
 * Inputs: Invoke AcpFixture configuration and local workspace
 * Outputs: Invoke AcpFixture results
 * Logging: Caller output and diagnostics
 * ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
 * SideEffects: May launch OpenCode sessions, invoke local models and write session evidence.
 * Recovery: Check for an active session before resuming or repeating a case.
 */
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';

const [executable, cwd, model, prompt, approvalMode] = process.argv.slice(2);
if (!executable || !cwd || !model) throw new Error('Expected OpenCode executable, workspace and model.');
const turns = approvalMode === '--prompt-file' ? JSON.parse(await readFile(prompt, 'utf8')) : prompt ? [prompt] : [];
if (!Array.isArray(turns) || turns.some(turn => typeof turn !== 'string' || !turn.trim())) {
  throw new Error('Expected an array of nonempty prompt strings.');
}

const agent = spawn(executable, ['acp'], { cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'] });
const pending = new Map();
let requestId = 0;
let canaryApproved = false;

function send(message) {
  const line = JSON.stringify({ jsonrpc: '2.0', ...message });
  console.log(JSON.stringify({ utc: new Date().toISOString(), direction: 'to-agent', message: JSON.parse(line) }));
  agent.stdin.write(line + '\n');
}

function request(method, params) {
  const id = ++requestId;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    send({ id, method, params });
  });
}

const preferences = [
  [/storage|persistence|database/, /json file|local json|flat file|json/, 'Use local JSON storage with atomic replacement.'],
  [/concurren|atomic|writer/, /single.process|serial|atomic/, 'Support one process and serialize writes.'],
  [/error|status code|invalid input/, /http status|standard http|structured error|json error/, 'Use stable JSON errors and appropriate HTTP 400, 404 and 409 responses.'],
  [/accessib|wcag/, /wcag.*aa|aa compliance/, 'Target WCAG 2.2 AA.'],
  [/dependenc|framework/, /standard library|no dependenc|built.in|vanilla/, 'Use the standard library and minimal dependencies.'],
];

function formResponse(params) {
  if (params.mode !== 'form') return { action: 'decline' };
  const schema = params.requestedSchema;
  const content = {};
  const fields = Object.entries(schema?.properties ?? {}).filter(([key]) => !key.endsWith('_custom'));
  for (const [key, field] of fields) {
    const wording = [key, field.title, field.description].join(' ').toLowerCase();
    const preference = preferences.find(([pattern]) => pattern.test(wording)) ??
      (fields.length === 1 ? preferences.find(([pattern]) => pattern.test(String(params.message).toLowerCase())) : undefined);
    if (!preference) continue;
    const [, preferred, freeText] = preference;
    const selection = field.items ?? field;
    const choices = selection.oneOf ?? selection.anyOf ?? (selection.enum ?? []).map(value => ({ const: value }));
    const choice = choices.find(option => preferred.test(String(option.title ?? option.const).toLowerCase()));
    if (choice && typeof choice.const === 'string') {
      content[key] = field.type === 'array' ? [choice.const] : choice.const;
    } else if (schema.properties[key + '_custom']?.type === 'string' &&
               !(schema.required ?? []).includes(key)) {
      content[key + '_custom'] = freeText;
    } else if (field.type === 'string' && choices.length === 0) {
      content[key] = freeText;
    }
  }
  return Object.keys(content).length && (schema.required ?? []).every(key => Object.hasOwn(content, key))
    ? { action: 'accept', content }
    : { action: 'decline' };
}

function replyToAgent(message) {
  if (message.method === 'elicitation/create') {
    send({ id: message.id, result: formResponse(message.params) });
  } else if (message.method === 'session/request_permission') {
    const { toolCall, options } = message.params;
    const input = toolCall?.rawInput;
    const isCanary = approvalMode === '--allow-approval-canary' && !canaryApproved && toolCall?.name === 'shell' &&
      input?.command === 'echo guardian-approval-canary' && typeof input.cwd === 'string' &&
      resolve(input.cwd) === resolve(cwd);
    const decision = options.find(option => option.kind === (isCanary ? 'allow_once' : 'reject_once'));
    if (decision && isCanary) canaryApproved = true;
    const outcome = decision ? { outcome: 'selected', optionId: decision.optionId } : { outcome: 'cancelled' };
    send({ id: message.id, result: { outcome } });
  } else {
    send({ id: message.id, error: { code: -32601, message: 'Client method unavailable' } });
  }
}

const records = createInterface({ input: agent.stdout });
records.on('line', line => {
  const message = JSON.parse(line);
  console.log(JSON.stringify({ utc: new Date().toISOString(), direction: 'from-agent', message }));
  if (message.method && Object.hasOwn(message, 'id')) {
    replyToAgent(message);
  } else if (!message.method && pending.has(message.id)) {
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(JSON.stringify(message.error)));
    else resolve(message.result);
  }
});

function rejectPending(error) {
  for (const { reject } of pending.values()) reject(error);
  pending.clear();
}

agent.once('error', rejectPending);
agent.once('exit', (code, signal) => rejectPending(new Error(`ACP exited: ${code ?? signal}`)));

try {
  await request('initialize', { protocolVersion: 1, clientCapabilities: { elicitation: { form: {} } } });
  const session = await request('session/new', { cwd, mcpServers: [] });
  const selected = session.configOptions?.find(option => option.id === 'model');
  if (selected?.currentValue !== model) {
    await request('session/set_config_option', { sessionId: session.sessionId, configId: 'model', value: model });
  }
  for (const text of turns) {
    await request('session/prompt', { sessionId: session.sessionId, prompt: [{ type: 'text', text }] });
  }
} finally {
  agent.stdin.end();
}
