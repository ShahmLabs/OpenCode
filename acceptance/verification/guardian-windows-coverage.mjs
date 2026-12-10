import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [source, catalogFile] = process.argv.slice(2);
assert.ok(source && catalogFile, 'Pass Guardian preflight.js and a captured Windows-MCP catalog.');
const digest = createHash('sha256').update(readFileSync(source)).digest('hex');
assert.equal(digest, '421a2e76ec7442c108e899e15a945800a0d38609a8f29aa31fb06ab9f8904db4');
const preflight = await import(pathToFileURL(resolve(source)).href);
const catalog = JSON.parse(readFileSync(catalogFile, 'utf8'));
assert.equal(catalog.server, 'windows-mcp');
assert.ok(catalog.tools.includes('InvokeControl') && catalog.tools.includes('MultiEdit'));

function classify(name) {
  return {
    name,
    action: preflight.extractToolAction(name),
    shell: preflight.isShellExecutionTool(name),
    fileMutation: preflight.isFileMutationTool(name),
    processStart: preflight.isProcessStartTool(name),
  };
}

const controls = ['shell', 'write', 'process_start', 'mcp__windows-mcp__MultiEdit'].map(classify);
assert.ok(controls[0].shell && controls[1].fileMutation && controls[2].processStart && controls[3].fileMutation);
const live = catalog.tools.map(tool => classify(`${catalog.server}_${tool}`));
const result = {
  guardianPreflightSha256: digest,
  catalogVersion: catalog.version,
  positiveControls: controls,
  recognizedDesktopTools: live.filter(tool => tool.shell || tool.fileMutation || tool.processStart).length,
  desktopTools: live,
};
console.log(JSON.stringify(result, null, 2));
