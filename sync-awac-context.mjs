import { readFile, rename, writeFile, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';

const [source, destination, mode] = process.argv.slice(2);
const config = JSON.parse(await readFile(source, 'utf8'));
const modelId = config.model.slice('ollama/'.length);
const ollama = config.providers.ollama;
const statusUrl = new URL('../api/ps', `${ollama.settings.baseURL}/`);

let previous = '';
try {
  previous = await readFile(destination, 'utf8');
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

let context;
try {
  const response = await fetch(statusUrl, { redirect: 'error', signal: AbortSignal.timeout(1500) });
  if (response.ok) {
    const { models } = await response.json();
    const resident = models.find(({ name, device, digest }) =>
      name === modelId && device === 'CUDA0' && digest === 'b0ea21f0484288689102d58e3ac3f45528dd5b42441627b4cab1df027d6aa10b');
    if ([65536, 131072].includes(resident?.context_length)) context = resident.context_length;
  }
} catch {
  // AWAC may be starting or the model may have been unloaded.
}

if (context === undefined) {
  if (mode === '--resident-only') process.exit(0);
  let lastConfig;
  if (previous) {
    try {
      lastConfig = JSON.parse(previous.replace(/^\uFEFF/, ''));
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
    }
  }
  const lastContext = lastConfig?.providers?.ollama?.models?.[modelId]?.limit?.context;
  context = [65536, 131072].includes(lastContext) ? lastContext : 65536;
}

const model = ollama.models[modelId] ?? {};
// Keep long local turns near the 64K profile's prompt size when cache reuse is low.
if (context === 131072) config.compaction.buffer = '50%';
ollama.models[modelId] = { ...model, limit: { ...model.limit, context, input: context } };
const deferredTitle = new URL('./plugins/deferred-title/', import.meta.url).href;
const classifier = new URL('./plugins/autoclassifier/', import.meta.url).href;
config.plugins = [...new Set([...(config.plugins ?? []), deferredTitle, classifier])];
if (context === 65536) {
  const compaction = new URL('./plugins/compaction-64k/', import.meta.url).href;
  config.plugins = [...new Set([...(config.plugins ?? []), compaction])];
}
const next = `${JSON.stringify(config, null, 2)}\n`;
if (next !== previous) {
  const temporary = `${destination}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, next);
    await rename(temporary, destination);
    if (mode === '--resident-only') console.log(context);
  } finally {
    await rm(temporary, { force: true });
  }
}
