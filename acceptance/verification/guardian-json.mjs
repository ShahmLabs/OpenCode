import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [sanitizerModule, fallowOutput] = process.argv.slice(2);
if (!sanitizerModule || !fallowOutput) {
  throw new Error('Usage: node guardian-json.mjs <Guardian sanitizer module> <raw Fallow JSON>');
}

const { sanitizeObject, sanitizeString } = await import(pathToFileURL(resolve(sanitizerModule)));
const raw = readFileSync(fallowOutput, 'utf8');
const options = { includeRuntimeEnv: false };

assert.throws(() => JSON.parse(sanitizeString(raw, options).sanitized), SyntaxError);
const input = JSON.parse(raw);
input.secret_token = 'synthetic-fixture-value';
const { sanitized } = sanitizeObject(input, options);
const roundTrip = JSON.parse(JSON.stringify(sanitized));
assert.equal(roundTrip.clone_groups[0].token_count, input.clone_groups[0].token_count);
assert.equal(roundTrip.secret_token, '[REDACTED]');

console.log('String redaction broke the captured Fallow JSON. Structured redaction preserved the count and redacted the synthetic token.');
