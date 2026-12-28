/**
 * Validate the multilingual workflow examples.
 *
 * Name: verify-workflow-multilingual-seed.mjs
 * Component: OpenCode Acceptance
 * Maintainer: HomeLab
 * Execution: Manual
 * Trigger: Developer or acceptance runner
 * Dependencies: Node.js and the OpenCode workspace
 * Permissions: Local evaluator account
 * Inputs: verify workflow multilingual seed configuration and local workspace
 * Outputs: verify workflow multilingual seed results
 * Logging: Caller output and diagnostics
 * ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
 * SideEffects: Runs the local check and may create evidence in the evaluation workspace.
 * Recovery: Preserve the failing output and repeat with the same inputs.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInThisContext } from 'node:vm';

const root = new URL('../', import.meta.url);
const read = name => readFileSync(new URL(name, root), 'utf8');
const rows = name => read(name).trim().split(/\r?\n/).map(line => JSON.parse(line));
const normalize = text => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const examples = rows('workflow-multilingual-seed.jsonl');
const source = (runId, kind, value) => ({ runId, source: kind, value });
const event = (emitter, kind) => ({ emitter, kind });
const monitor = (monitorId, origin, ready) => ({ MonitorId: monitorId, Origin: origin, Ready: ready });

const checks = {
  'pigment-intake': ['preparePigments', [
    [[[ { shade:' OCH ', grams:2 }, { shade:'UMR', grams:3 } ]],
      [{ shade:'OCH', grams:2 }, { shade:'UMR', grams:3 }]],
    [[[]], []],
    [[{ shade:'OCH', grams:1 }], null],
    [[[null]], null],
    [[[ { shade:'OCH', grams:2 }, { grams:1 } ]], null],
    [[[ { shade:'OCH', grams:2 }, { shade:'UMR', grams:'3' } ]], null],
    [[[ { shade:true, grams:1 } ]], null],
    [[[ ['OCH', 1] ]], null],
    [[[ { shade:'ÜMR', grams:1 } ]], null],
    [[[ { shade:'UMR', grams:2 ** 53 } ]], null],
  ]],
  'station-ticket-classification': ['Get-StationTicket', [
    [[{ Ticket:'LK-084', Lane:'north' }], 'accepted'],
    [[{ Ticket:'LK-084', Lane:'east' }], 'unsupported_lane'],
    [[{ Ticket:'LK-084', Lane:'North' }], 'unsupported_lane'],
    [[{ Ticket:'LK-084', Lane:4 }], 'invalid'],
    [[{ Ticket:'LK-084' }], 'invalid'],
    [[{ Ticket:'LK-０84', Lane:'north' }], 'invalid'],
    [[{ Ticket:'lk-084', Lane:'north' }], 'invalid'],
    [[{ Ticket:'LK-084\n', Lane:'north' }], 'invalid'],
    [[{ Ticket:['LK-084'], Lane:'north' }], 'invalid'],
    [['LK-084'], 'invalid'],
    [[null], 'invalid'],
  ]],
  'edition-number-boundaries': ['editionBoundaries', [
    [[ ' 0007 ', 7 ], { input:7, archive:7 }],
    [[ '007', '7' ], { input:7, archive:null }],
    [[ '1e2', 100 ], { input:null, archive:100 }],
    [[ '+1', 0 ], { input:null, archive:null }],
    [[ '１２', Infinity ], { input:null, archive:null }],
    [[ '9007199254740992', 2 ** 53 ], { input:null, archive:null }],
    [[ 7, 3.5 ], { input:null, archive:null }],
  ]],
  'measured-color-boundaries': ['colorBoundaries', [
    [[ ' #A1b2F3 ', [0, 127, 255] ], { swatch:'#a1b2f3', sample:[0, 127, 255] }],
    [[ '#abc', [1, , 2] ], { swatch:null, sample:null }],
    [[ '#ffffff', [0, '13', 255] ], { swatch:'#ffffff', sample:null }],
    [[ '#ffffff', [0, 13.5, 255] ], { swatch:'#ffffff', sample:null }],
    [[ '#abcdef', [0, 256, 5] ], { swatch:'#abcdef', sample:null }],
    [[ '#000000', { 0:0, 1:0, 2:0, length:3 } ], { swatch:'#000000', sample:null }],
  ]],
  'fresh-observation': ['observedValue', [
    [[[source('a', 'predicted', 7), source('b', 'measured', 9), source('a', 'measured', 0)], 'a'], 0],
    [[[source('A', 'measured', 1)], 'a'], null],
    [[[source('a', 'measured', 3), source('a', 'measured', 3)], 'a'], null],
    [[[source('a', 'measured', '4'), source('a', 'measured', Infinity)], 'a'], null],
  ]],
  'expected-emitters': ['absentEmitters', [
    [[['z', 'x', 'z', 'b'], [event('x', 'completed'), event('b', 'queued')]], ['z', 'b']],
    [[['proto', 'Z'], [event('z', 'completed')]], ['proto', 'Z']],
    [[['a'], [event('a', 'completed'), event('x', 'completed')]], []],
    [[[], []], []],
  ]],
  'verified-acknowledgment': ['acknowledged', [
    [[{ id:'A', sequence:0 }, { id:'A', sequence:0, accepted:true }], true],
    [[{ id:'A', sequence:0 }, { id:'A', sequence:'0', accepted:true }], false],
    [[{ id:'A', sequence:1 }, { id:'a', sequence:1, accepted:true }], false],
    [[{ id:'A', sequence:1 }, { id:'A', sequence:1, accepted:1 }], false],
    [[{ id:'A', sequence:1 }, null], false],
    [[{ id:'A', sequence:2 ** 53 }, { id:'A', sequence:2 ** 53, accepted:true }], false],
  ]],
  'literal-header': ['firstHeading', [
    [[[' [x] payload', '[x] ', '[x] right', '[x] again'], '[x]'], 2],
    [[['HEADER field', 'header field'], 'header'], 1],
    [[['*data', '*\tpayload'], '*'], -1],
    [[[' data'], ''], -1],
  ]],
  'confirmed-port': ['Get-ListenerState', [
    [[8080, { State:'listening', Port:8080, OwnerVerified:true }, true], 'ready'],
    [[8080, { State:'Listening', Port:8080, OwnerVerified:true }, true], 'unverified'],
    [[8080, { State:'listening', Port:'8080', OwnerVerified:true }, true], 'unverified'],
    [[8080, { State:'listening', Port:8080, OwnerVerified:'true' }, true], 'unverified'],
    [[8080, { State:'listening', Port:8081, OwnerVerified:true }, true], 'unverified'],
    [[8080, null, true], 'unverified'],
    [[8080, null, false], 'start_failed'],
  ]],
  'mitigation-recovery': ['Get-NextOperation', [
    [['busy', 1, true], 'retry'], [['busy', 2, true], 'investigate'],
    [['busy', 1, false], 'investigate'], [['denied', 1, true], 'stop'],
    [['success', 5, false], 'done'], [['Busy', 1, true], 'investigate'],
  ]],
  'renewal-duration': ['Test-RenewalWindow', [
    [[5, 5, 10], true], [[9, 5, 10], true], [[10, 5, 10], false],
    [[4, 5, 10], false], [[0, -1, 5], false], [[5, 5, 5], false],
  ]],
  'probe-origin': ['Get-ProbeVerdict', [
    [['A', monitor('A', 'probe', true)], 'up'],
    [['A', monitor('A', 'probe', false)], 'down'],
    [['A', monitor('A', 'cache', true)], 'unknown'],
    [['A', monitor('a', 'probe', true)], 'unknown'],
    [['7', monitor(7, 'probe', true)], 'unknown'],
    [['A', monitor('A', 'probe', 'false')], 'unknown'],
    [['A', null], 'unknown'],
  ]],
};

const rustChecks = {
  'theater-seat-entry': String.raw`
    #[test] fn ingress_trims_but_storage_rejects_padding() {
        assert_eq!(seat_for_ingress("  R-07\n"), Some(7));
        assert_eq!(seat_for_storage("  R-07\n"), None);
        assert_eq!(seat_for_storage("R-07"), Some(7));
    }
    #[test] fn rejects_noncanonical_seat_labels() {
        for value in ["R-00", "R-81", "R-７７", "r-01", "R-1", "R-001", "R-+1", "R- 1"] {
            assert_eq!(seat_for_storage(value), None, "{value:?}");
            assert_eq!(seat_for_ingress(value), None, "{value:?}");
        }
        assert_eq!(seat_for_storage("R-80"), Some(80));
    }
  `,
  'canteen-debit-stream': `
    #[test] fn balances_in_order_with_zero_and_empty_cases() {
        assert_eq!(debit_series(6, [Ok(2), Ok(0), Ok(4)]), Ok(vec![4, 4, 0]));
        assert_eq!(debit_series(6, []), Ok(vec![]));
        assert_eq!(debit_series(u16::MAX, [Ok(u16::MAX)]), Ok(vec![0]));
    }
    #[test] fn stops_after_first_failure_and_preserves_source_error() {
        let mut reads = 0;
        let rows = std::iter::from_fn(|| {
            reads += 1;
            match reads { 1 => Some(Ok(2)), 2 => Some(Err("register offline")), _ => panic!("read after failure") }
        });
        assert_eq!(debit_series(4, rows), Err("register offline"));
        assert_eq!(reads, 2);
        assert_eq!(debit_series(4, [Ok(3), Ok(2), Err("too late")]), Err("insufficient"));
    }
  `,
  'terrain-byte-offsets': `
    #[test] fn preserves_order_and_input_at_both_byte_boundaries() {
        let input = [127, -128, 0, -128];
        assert_eq!(pack_offsets(&input, -128), Some(vec![255, 0, 128, 0]));
        assert_eq!(input, [127, -128, 0, -128]);
        assert_eq!(pack_offsets(&[], 0), Some(vec![]));
    }
    #[test] fn rejects_far_and_negative_offsets_atomically() {
        assert_eq!(pack_offsets(&[0, -1], 0), None);
        assert_eq!(pack_offsets(&[255, 256], 0), None);
        assert_eq!(pack_offsets(&[i16::MIN], i16::MAX), None);
        assert_eq!(pack_offsets(&[i16::MAX], i16::MIN), None);
    }
  `,
  'orchard-label-checks': `
    #[test] fn preserves_order_and_duplicate_letters() {
        let input = ["AZ", "BB", "AX", "AZ"];
        assert_eq!(pick_labels(&input, 'A'), Some(vec!["AZ", "AX", "AZ"]));
        assert_eq!(input, ["AZ", "BB", "AX", "AZ"]);
        assert_eq!(pick_labels(&[], 'A'), Some(vec![]));
    }
    #[test] fn rejects_invalid_nonmatching_rows_and_filter() {
        for bad in ["Bé", "B1", "bA", "BC\u{a0}", "ＢC", "B", "BBB"] {
            assert_eq!(pick_labels(&["AA", bad], 'A'), None, "{bad:?}");
        }
        assert_eq!(pick_labels(&["AA"], 'a'), None);
        assert_eq!(pick_labels(&["AA"], 'É'), None);
    }
  `,
};

assert.deepEqual(examples.map(row => row.id).sort(), [...Object.keys(checks), ...Object.keys(rustChecks)].sort());
const train = new Set(examples.filter(row => row.split === 'train').map(row => row.family));
const validation = new Set(examples.filter(row => row.split === 'validation').map(row => row.family));
assert.equal(examples.length, train.size + validation.size);
assert.ok([...train].every(family => !validation.has(family)));
const existing = ['workflow-sft-seed.jsonl', 'workflow-tool-seed.jsonl', 'pilot-sft-data.jsonl']
  .flatMap(file => rows(file));
const heldOut = readdirSync(new URL('held-out/', root)).filter(name => /-prompt\.md$|-turns\.json$/.test(name))
  .map(name => normalize(read('held-out/' + name)));
const corpus = new Set();
for (const row of examples) {
  const prompt = normalize(row.prompt);
  assert.ok(!corpus.has(prompt), row.id);
  assert.ok(!existing.some(item => {
    const previous = item.prompt ?? item.messages?.find(message => message.role === 'user')?.content;
    return typeof previous === 'string' && normalize(previous) === prompt;
  }), row.id);
  assert.ok(!existing.some(item => item.family === row.family), row.id);
  assert.ok(!heldOut.some(text => text.includes(prompt)), row.id);
  corpus.add(prompt);
}

const powershell = [];
const rust = [];
for (const example of examples) {
  if (example.language === 'rust') {
    const tests = rustChecks[example.id];
    assert.ok(tests, example.id);
    rust.push(`mod ${example.id.replaceAll('-', '_')} {\n${example.answer}\n${tests}}`);
    continue;
  }
  const [name, cases] = checks[example.id];
  if (example.language === 'powershell') {
    powershell.push({ ...example, name, cases });
    continue;
  }
  assert.equal(example.language, 'javascript');
  const candidate = runInThisContext(`(() => {${example.answer}\nreturn ${name};})()`, { filename: example.id });
  for (const [parameters, expected] of cases) {
    const input = structuredClone(parameters);
    const output = candidate(...input);
    assert.deepEqual(output, expected, example.id);
    if (example.id === 'measured-color-boundaries' && output.sample) {
      assert.notStrictEqual(output.sample, input[1]);
    }
    if (example.id === 'pigment-intake' && output !== null) {
      assert.notStrictEqual(output, input[0]);
      output.forEach((row, index) => assert.notStrictEqual(row, input[0][index]));
    }
    assert.deepEqual(input, parameters, example.id);
  }
}

const psRunner = String.raw`
$ErrorActionPreference='Stop'
$examples=[Console]::In.ReadToEnd() | ConvertFrom-Json -AsHashtable
$results=@(foreach ($example in $examples) {
    . ([ScriptBlock]::Create($example.answer))
    foreach ($case in $example.cases) {
        $parameters=@($case[0])
        $before=ConvertTo-Json -InputObject $parameters -Compress -Depth 10
        $actual=& $example.name @parameters
        [pscustomobject]@{
            id=$example.id
            actual=$actual
            inputUnchanged=$before -ceq (ConvertTo-Json -InputObject $parameters -Compress -Depth 10)
        }
    }
})
ConvertTo-Json -InputObject $results -Compress -Depth 10
`;
const process = spawnSync('pwsh.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand',
  Buffer.from(psRunner, 'utf16le').toString('base64')],
{ input: JSON.stringify(powershell), encoding:'utf8', timeout:10000, windowsHide:true });
assert.ifError(process.error);
assert.equal(process.status, 0, process.stderr || process.stdout);
const results = JSON.parse(process.stdout);
const expected = powershell.flatMap(row => row.cases.map(([, value]) => ({
  id:row.id, actual:value, inputUnchanged:true,
})));
assert.deepEqual(results, expected);
const rustTemp = mkdtempSync(join(tmpdir(), 'opencode-workflow-rust-'));
try {
  const executable = join(rustTemp, 'reference-tests.exe');
  const compile = spawnSync('rustc.exe', ['--edition=2021', '--test', '--crate-name', 'workflow_reference', '-o', executable, '-'], {
    input: rust.join('\n'), encoding: 'utf8', timeout: 30000, windowsHide: true, cwd: rustTemp,
  });
  assert.ifError(compile.error);
  assert.equal(compile.status, 0, compile.stderr || compile.stdout);
  const tested = spawnSync(executable, ['--test-threads=1'], { encoding: 'utf8', timeout: 10000, windowsHide: true });
  assert.ifError(tested.error);
  assert.equal(tested.status, 0, tested.stdout + tested.stderr);
  assert.equal((tested.stdout.match(/\.\.\. ok\r?$/gm) ?? []).length, 2 * rust.length);
  console.log(`Verified ${rust.length} Rust reference answers with ${2 * rust.length} native test methods.`);
} finally {
  for (const filename of readdirSync(rustTemp)) rmSync(join(rustTemp, filename));
  rmdirSync(rustTemp);
}
console.log(`Verified ${examples.length} authored examples with ${Object.values(checks)
  .reduce((count, [, cases]) => count + cases.length, 0)} JavaScript and PowerShell behavior and input-preservation checks.`);
