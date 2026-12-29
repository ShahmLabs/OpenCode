/**
 * Summary: Synchronize the selected model context with AWAC.
 * Description: Launcher or watchdog uses source path, destination path and optional mode to produce updated runtime json.
 * Name: SyncAWACContext.mjs
 * Component: OpenCode
 * Maintainer: HomeLab
 * Execution: Windows host
 * Trigger: Launcher or watchdog
 * Parameters: Source path, destination path and optional mode
 * Dependencies: Node.js and AWAC
 * Permissions: Current user with access to the managed profile
 * Inputs: Source path, destination path and optional mode
 * Outputs: Updated runtime JSON
 * Logging: Caller diagnostics and errors
 * ExitCodes: Check host or child process status on failure
 * SideEffects: Updated runtime JSON
 * Recovery: Restore the prior profile and check model availability.
 * Example: Inspect SyncAWACContext.mjs before invoking through Launcher or watchdog
 */
import { readFile, rename, writeFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

const [source, destination, mode] = process.argv.slice(2);
const config = JSON.parse(await readFile(source, 'utf8'));
const servers = config.mcp?.servers;
const lab = servers?.labmcp;
if (lab && process.env.LABMCP_SOURCE) {
  const root = process.env.LABMCP_SOURCE.replaceAll('\\', '/').replace(/\/$/, '');
  lab.command = [root + '/.venv/Scripts/pythonw.exe', '-I', '-B', root + '/server.py'];
}
const flipper = servers?.flipper;
if (flipper) {
  flipper.command[0] = process.env.UV_EXE || 'uv';
  flipper.command[3] = fileURLToPath(new URL('../FlipperMcp/server.py', import.meta.url));
}
const windows = servers?.['windows-mcp'];
if (windows && process.env.UV_EXE) windows.command[0] = process.env.UV_EXE;
const modelId = config.model.slice('ollama/'.length).split('#', 1)[0];
const ollama = config.providers.ollama;
const statusUrl = new URL('../api/ps', `${ollama.settings.baseURL}/`);

let previous = '';
try {
  previous = await readFile(destination, 'utf8');
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

const model = ollama.models[modelId] ?? {};
const capacity = Math.min(model.limit?.context ?? Infinity, model.limit?.input ?? Infinity);
const valid = value => Number.isSafeInteger(value) && value > 0;
const qwen4 = 'OS-Software/Qwen4-35B-A3B-Heretic-v3:ud-iq4_xs';
const qwenDigest = '40c7bdd2fd62becb73f69e1a2b921892047deff976376091ceba6419f8064e01';
let qwenContext;
let context;
try {
  const response = await fetch(statusUrl, { redirect: 'error', signal: AbortSignal.timeout(1500) });
  if (response.ok) {
    const { models } = await response.json();
    const moe = models.find(m => m.name === qwen4 && m.device === 'CUDA0' && m.digest === qwenDigest);
    if ([65536, 131072].includes(moe?.context_length)) qwenContext = moe.context_length;
    const resident = models.find(({ name, device, digest }) =>
      name === modelId && device === 'CUDA0' && digest === 'b0ea21f0484288689102d58e3ac3f45528dd5b42441627b4cab1df027d6aa10b');
    if (valid(resident?.context_length)) context = resident.context_length;
  }
} catch {
  // AWAC may be starting or the model may have been unloaded.
}

if (context === undefined) {
  if (!qwenContext && mode === '--resident-only') process.exit(0);
  let lastConfig;
  if (previous) {
    try {
      lastConfig = JSON.parse(previous.replace(/^\uFEFF/, ''));
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
    }
  }
  const lastContext = lastConfig?.providers?.ollama?.models?.[modelId]?.limit?.context;
  context = valid(lastContext) ? lastContext : 65536;
}

// Offer idle Qwen4 only when this AWAC installation advertises it.
let available = !!qwenContext;
if (!available) {
  try {
    const response = await fetch(new URL('tags', statusUrl), { redirect: 'error', signal: AbortSignal.timeout(1500) });
    if (response.ok) available = (await response.json()).models.some(m => m.name === qwen4 && m.digest === qwenDigest);
  } catch {
    // The catalog may be unavailable while AWAC starts.
  }
}
if (available) {
  const size = qwenContext ?? 131072;
  ollama.models[qwen4] = { body: model.body, variants: model.variants, limit: { context: size, input: size } };
}

context = Math.min(context, capacity);
const activeContext = qwenContext ?? context;
config.compaction.buffer = activeContext === 131072 ? '15%' : '5%';
ollama.models[modelId] = { ...model, limit: { ...model.limit, context, input: context } };
const deferredTitle = new URL('../plugins/deferred-title/', import.meta.url).href;
const classifier = new URL('../plugins/autoclassifier/', import.meta.url).href;
config.plugins = [...new Set([...(config.plugins ?? []), deferredTitle, classifier])];
if (activeContext === 65536) {
  const compaction = new URL('../plugins/compaction-64k/', import.meta.url).href;
  config.plugins = [...new Set([...(config.plugins ?? []), compaction])];
}
const next = `${JSON.stringify(config, null, 2)}\n`;
if (next !== previous) {
  const temporary = `${destination}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, next);
    await rename(temporary, destination);
    if (mode === '--resident-only') console.log(activeContext);
  } finally {
    await rm(temporary, { force: true });
  }
}
