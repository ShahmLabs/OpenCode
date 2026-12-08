# Final acceptance

**Deployment acceptance is incomplete.** The baseline ledger assigns a verdict to every component. The isolated harness improved some outcomes and regressed on others.

| Gate | Current state |
| --- | --- |
| Pristine workspace and baseline fixture tests | Verified. Seven tests passed and syntax check passed. |
| Evaluator isolation | The headless profile omits production vault instructions and permissions. A live control read a fixture file and received `Permission denied: external_directory` for a benign evaluator file outside the workspace. Evidence is under `memory-isolation/EXECUTION-TRACES/test21-20261208-114831`. The user waived the disposable guest requirement for the headless host baseline. |
| Original suite | 2 PASS, 7 PARTIAL, 2 FAIL and 9 BLOCKED, including the prior results for 01–02. The candidate matrix covers all 20 components and has 17 fresh sessions. Cloudflare Security Audit, Claude Red and Windows-MCP lack their required scoped integration or desktop. See the [test ledger](INDIVIDUAL-TEST-RESULTS/README.md) and [candidate matrix](BENCHMARK-COMPARISON.md). |
| Model and harness diagnoses | Fresh runs show repeated denial retries, incomplete integration discovery, missing boundary tests and changes that verified only part of the brief. |
| Harness comparison | Both guidance-only sensor runs failed the null-input check and timed out. With the fixed offline verifier, the sensor and job-selection reruns passed all independent checks. Showing already approved shell commands enabled the OSV scan and Kali inventory. A synthetic probe verified the skill namespace guard. |
| Fine-tuning | The public feasibility analysis and pinned QLoRA pilot configuration are available. Exact checkpoint lineage and local training-runtime verification remain open. No adapter was trained. |
| Production | The administrator applied the authorized 2 GiB AWAC recovery reserve change and verified Normal mode. The pinned 27B is resident at 64K. HEVC acknowledged the drain and AWAC verified zero active HEVC tickets. The original OpenCode production profile remains in use. [AWAC and HEVC rollback](ROLLBACK.md) |

The host-safe cases used the local inference route, fresh workspaces and one inference session at a time. The general guidance candidate remains isolated. The command descriptions and skill namespace guard have direct test evidence in the bounded harness. Broader deployment needs repeated correctness and security comparisons.

The offline workspace verifier also captured a failing test followed by eight passing tests during the Karpathy rerun. Independent checks confirmed the concurrency fix and caught two remaining invalid-quantity defects. The UB-mode agent chose other commands, and its implementation produced three test failures in the independent run. See the [workspace verification results](BENCHMARK-COMPARISON.md#workspace-verification-follow-up).

The baseline resumed with the pinned model at 64K after the 128K load rolled back. Tests 09 and 10 each have separate traces for the provider outage and the resumed agent run. The [test ledger](INDIVIDUAL-TEST-RESULTS/README.md) records the evaluated results.
