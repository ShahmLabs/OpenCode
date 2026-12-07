import { readFile, rename, writeFile, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';

const [source, destination] = process.argv.slice(2);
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
  const response = await fetch(statusUrl, { signal: AbortSignal.timeout(1500) });
  if (response.ok) {
    const { models } = await response.json();
    context = models?.find(({ name }) => name === modelId)?.context_length;
  }
} catch {
  // AWAC may be starting or the model may have been unloaded.
}

if (!Number.isSafeInteger(context) || context <= 0) {
  const lastConfig = previous ? JSON.parse(previous) : {};
  context = lastConfig.providers?.ollama?.models?.[modelId]?.limit?.context ?? 65536;
}

ollama.models[modelId] = { ...ollama.models[modelId], limit: { context, input: context } };
const next = `${JSON.stringify(config, null, 2)}\n`;
if (next !== previous) {
  const temporary = `${destination}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, next);
    await rename(temporary, destination);
  } finally {
    await rm(temporary, { force: true });
  }
}
