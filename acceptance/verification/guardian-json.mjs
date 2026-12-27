/**
 * Process the Guardian JSON fixture.
 *
 * Name: guardian-json.mjs
 * Component: OpenCode Acceptance
 * Maintainer: HomeLab
 * Execution: Manual
 * Trigger: Developer or acceptance runner
 * Dependencies: Node.js and the OpenCode workspace
 * Permissions: Local evaluator account
 * Inputs: guardian json configuration and local workspace
 * Outputs: guardian json results
 * Logging: Caller output and diagnostics
 * ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
 * SideEffects: Runs the local check and may create evidence in the evaluation workspace.
 * Recovery: Preserve the failing output and repeat with the same inputs.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [sanitizerModule, fallowOutput, candidateModule] = process.argv.slice(2);
if (!sanitizerModule || !fallowOutput) {
  throw new Error('Usage: node guardian-json.mjs <Guardian sanitizer module> <raw Fallow JSON> [candidate module]');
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

if (candidateModule) {
  const candidate = await import(pathToFileURL(resolve(candidateModule)));
  const clean = candidate.sanitizeToolResultWithMeta({ output: raw }, options);
  assert.deepEqual(JSON.parse(clean.sanitized.output), JSON.parse(raw));
  assert.equal(clean.redactedCount, 0);

  const mixed = candidate.sanitizeToolResultWithMeta({ output: JSON.stringify(input) }, options);
  assert.deepEqual(JSON.parse(mixed.sanitized.output), roundTrip);
  assert.ok(mixed.redactedCount > 0);

  const array = '[{"token_count":135,"secret_token":"synthetic-fixture-value"}]';
  assert.deepEqual(JSON.parse(candidate.sanitizeString(array, options).sanitized), [
    { token_count: 135, secret_token: '[REDACTED]' },
  ]);

  const duplicate = '{"secret_token":"discarded-fixture-value","secret_token":"retained-fixture-value"}';
  const duplicateOutput = candidate.sanitizeString(duplicate, options).sanitized;
  assert.equal(JSON.parse(duplicateOutput).secret_token, '[REDACTED]');
  assert.ok(!duplicateOutput.includes('fixture-value'));

  const text = 'secret_token=synthetic-fixture-value';
  assert.deepEqual(candidate.sanitizeString(text, options), sanitizeString(text, options));
  assert.ok(!candidate.sanitizeString(text, options).sanitized.includes('synthetic-fixture-value'));
  console.log('Candidate tool output preserves valid JSON, redacts synthetic secrets, and retains text redaction.');
}
