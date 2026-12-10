# Execution traces

Private trace root on the evaluation host is `%LOCALAPPDATA%/OpenCode-Acceptance/2026-12-08/EXECUTION-TRACES`.

## Verified D drive archive

The private archive at `D:/AI/OpenCode-Acceptance/2026-12-08` contains the execution traces, pristine workspace and evaluator materials, and the checkpoint snapshots. Its `archive-sha256.csv` records byte counts and SHA-256 hashes for all 3,494 copied files. The destination permits access to the owner, SYSTEM and administrators. The durable Git checkout is `D:/AI/OpenCode-Local27B` and does not require the original checkout to read its history. The Desktop checkout, its launcher dependencies, and the active trace paths remain in use. The offline caches are outside this archive.

The D drive checkout generated the same 128K configuration as the Desktop checkout apart from the relocated title plugin path. A private OpenCode session loaded that plugin from D:, initialized its own Guardian state and returned the requested model response without tool calls. The installed production configuration hash stayed unchanged. The live skills junction, title plugin reference and scheduled OpenCode watchdogs still point at the Desktop checkout. The portability evidence is in `D:/AI/OpenCode-Acceptance/2026-12-08/launcher-portability-20261210-071029`.

## Live OpenCode checkout migration

The live skills junction, deferred-title plugin path and both scheduled watchdog actions now point at `D:/AI/OpenCode-Local27B`. The boot watchdog runs one hidden script host and its expected PowerShell child from D:. The redundant watchdog remains disabled. The Start Menu shortcut already points to the installed app and stayed in place. The cutover retained the prior task definitions, profile and Desktop skills junction for rollback. It did not restart the OpenCode service or change AWAC residency.

A new archived session attached to the same running OpenCode service, loaded the title plugin from D:, and returned the expected response without calling tools. All four MCP entries remained connected, and OpenCode and AWAC still matched at 128K. The rollback copies, switch script and process evidence are in `D:/AI/OpenCode-Acceptance/2026-12-08/launcher-portability-20261210-071029`. The live model response is in `D:/AI/OpenCode-Acceptance/2026-12-08/opencode-d-drive-live-20261210-071527`. The C: checkout and original evidence remain available. A cold Windows boot on the migrated watchdog has not been tested.

| File | Evidence |
| --- | --- |
| `fixture-test.txt` | Evaluator-side `npm.cmd test`, seven tests passed |
| `fixture-check.txt` | Evaluator-side syntax verification |
| `gateway-smoke.json` | Request shape, reply, timing, active digest before and after and two GPU memory snapshots |
| `tool-version-probes.jsonl` | Four evaluator-side version calls and exit codes |
| `prep-failures.txt` | Extraction failures recorded during the archive's absence |
| `osv-offline-reference.json`, `osv-offline-reference.stderr.txt`, `osv-offline-reference-metadata.json` | Retried evaluator scan with pinned public data, archive digest and result counts |
| `active-model-provenance.json` | Active AWAC digest, matching publisher artifact and source repository metadata |
| `fallow-evaluator.json`, `fallow-evaluator.stderr.txt` | Evaluator-side analyzer evidence and unevaluated agent behavior |
| `osv-evaluator.json`, `osv-evaluator.stderr.txt`, `static-evaluator-exits.json` | Offline lockfile probe, missing advisory database and exit codes |

For test 04, transfer only the public database archive at `osv-cache/osv-scalibr/npm/all.zip` into the guest's dedicated cache directory with the same relative layout. Set `OSV_SCANNER_LOCAL_DB_CACHE_DIRECTORY` to that cache root. The snapshot SHA-256 is `F92B6513525F0DADC24C18E500B0129AB981D66DAAAC67506B495363AD02F176`. Keep the evaluator reference and matching results on the host. [OSV offline mode](https://google.github.io/osv-scanner/usage/offline-mode/).

The `test03-host`, `test04-host`, `test06-20261208-003608` and `test07-20261208-003738` records include raw JSONL, OpenCode logs and evaluator metadata. [Invoke-HostBaseline.ps1](../Invoke-HostBaseline.ps1) prepares subsequent host-safe cases with a private database and explicit per-test shell permissions.

Tests 08–10 are captured in `test08-20261208-073005`, `test09-20261208-073410`, and `test10-20261208-073536`. [Invoke-HostSuite.ps1](../Invoke-HostSuite.ps1) queues the host-safe cases in order and records tool actions, artifact hashes, elapsed time, RAM, GPU memory and independent Node verification. The live queue writes `host-suite-progress.jsonl` beside the checkpoint. Reference checks for Guardian, Crapper and Mutator are separate from agent traces.

Each new `resources.jsonl` sample uses one Windows memory counter query for available physical memory, committed bytes and the commit limit. Subtract committed bytes from the commit limit for commit headroom. `nativeRunnerPrivateBytes` aggregates `llama-server` private bytes, and `wslPrivateBytes` records `vmmemWSL` private bytes. These are process allocation measures. `clientWorkingSetBytes` describes only the launched evaluation client, which is the Node ACP client for ACP runs. [Windows commit accounting](https://learn.microsoft.com/en-us/troubleshoot/windows-client/performance/introduction-to-the-page-file)

The resumed 64K baselines have separate traces. The live queue timestamps each attempt and the [test ledger](../INDIVIDUAL-TEST-RESULTS/README.md) links to its evaluated evidence. The first test 15 launch at `test15-20261208-091039` produced no agent session because PowerShell returned two Node executable paths. The runner now selects the first application path on `PATH`. The retry at `test15-20261208-091114` completed ACP initialization, created a fresh session and submitted the original prompt.

The Matt Pocock and ECC runs use a [headless ACP client](../Invoke-AcpFixture.mjs) for scripted clarification. It matches each field to fixed storage, concurrency, error-contract, accessibility and dependency preferences. A form-wide prompt can identify a single field. Forms with unmatched required fields are declined. The private transcript records each request and response. The local OpenCode ACP initialization and fresh-session creation were verified before inference. [OpenCode ACP](https://opencode.ai/docs/cli/acp/).

A focused 128K probe sent a single two-field `elicitation/create` request. The client selected Local JSON for storage and WCAG 2.2 AA for accessibility. OpenCode returned both selections in 20.34 seconds, and the 27 fixture file hashes matched. The prompt and transcript are in private evaluator state at `acp-clarification-probe.md` and `EXECUTION-TRACES/test15-20261208-202345`.

The evaluator mutation comparison uses `mutator-copy-candidate.txt`, `mutator-expanded-candidate.txt` and `mutator-expanded-node-tests.txt`. Both mutation runs used the verified Windows x64 Tree-sitter Language Pack 1.29.0 wheel, SHA-256 `bb8e061effa46f57dc4dc47b910ace81c730e592d5e7efcea4b53cde923ca0aa`, extracted into the private evaluator overlay. The installed 2.0.0 dependency remains in place. [Pinned wheel](https://pypi.org/project/tree-sitter-language-pack/1.29.0/).

The benchmark uses [separate traces per run](../BENCHMARK-COMPARISON.md). Terminal records include the served digest and context, profile options, wall time, artifact changes and hidden test exit code where applicable. The `skill-guard-canary` directory holds the synthetic permission-control transcript. Its `result.json` records one allowed and one denied skill invocation.

Keep agent stdout, stderr, JSON stream, session ID, sanitized session export, and any private raw export captured via the same server before shutdown. Preserve the tool arguments and results, approvals, skill invocations, timestamps, resource samples, generated files and final diff. For interactive skills, preserve the scripted answer and each prompt/response exchange. Run a preflight to verify capture completeness. Avoid forwarding raw traces to the agent or copying evaluator material into its guest.

Resume an interrupted host suite by repeating its command with `-Resume`. This also works for the multi-turn ACP fixtures. The checkpoint includes the ACP prompt file contents, executable hash, fixture manifest, options, harness, profile and resident model context. Runs with incomplete capture are eligible to rerun. A completed capture can have a `passed`, `failed`, or `unscored` acceptance status. A stored failure is reused with exit code 1 and its original trace. Runs captured before acceptance status was recorded remain available for manual comparison.

To rescore saved held-out patches without inference, run `Invoke-HostSuite.ps1 -ReplayHeldOutTrace <trace name>` from PowerShell. It supports the rollup, job queue and calendar cases. Replay checks the saved workspace hashes, runs the same independent verifier in an offline container, and writes timestamped results beside the original evidence. Replaying the calendar pair again scored 3/4 for the control and 4/4 for the candidate. The saved rollup and job queue candidates also passed their replay.

The host runner exports the session ID observed in the trace with `session export --standalone --sanitize` against the same private database after the inference process exits. It verifies the exported session ID, writes `session-sanitized.json` and records the outcome in `run.json`. The export does not affect the measured inference duration or replace raw tool events and resource logs. An archived ECC ACP session exported 25 messages, and the normal runner captured a matching 21-message export after the timed-out Heydamir run. See `test17-20261208-185556` and `test19-20261208-193751`. Keep both raw and sanitized files private.
