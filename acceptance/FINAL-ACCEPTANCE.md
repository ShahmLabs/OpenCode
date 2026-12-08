# Final acceptance

**Deployment acceptance is incomplete.** The baseline ledger assigns a verdict to every component. The isolated harness improved some outcomes and regressed on others.

| Gate | Current state |
| --- | --- |
| Pristine workspace and baseline fixture tests | Verified. Seven tests passed and syntax check passed. |
| Evaluator isolation | The headless profile omits production vault instructions and permissions. A live control read a fixture file and received `Permission denied: external_directory` for a benign evaluator file outside the workspace. Evidence is under `memory-isolation/EXECUTION-TRACES/test21-20261208-114831`. The user waived the disposable guest requirement for the headless host baseline. |
| Original suite and remaining prerequisites | The original ledger records 2 PASS, 7 PARTIAL, 2 FAIL and 9 BLOCKED, including the prior results for 01–02. The first candidate matrix covers 20 components. The follow-up verified Cloudflare's named skill in a source-only review and passed the offline UML visualization. Claude Red was not exercised in the isolated profile. Windows-MCP and Guardian's desktop checks await the Windows Sandbox reboot, which the user deferred. Agent Scan verification stays offline at the user's direction. [Original ledger and follow-up](INDIVIDUAL-TEST-RESULTS/README.md), [candidate matrix](BENCHMARK-COMPARISON.md#component-rerun). |
| Model and harness diagnoses | Fresh runs show repeated denial retries, incomplete integration discovery, missing boundary tests and changes that verified only part of the brief. |
| Harness comparison | The fixed offline verifier enabled passing sensor and job-selection reruns. Command guidance enabled the OSV scan and Kali inventory. Open Code Review completed its delegate workflow, and the evaluator independently confirmed the patch regression. The isolated Mutator command reached 19/21 kills, and an independent rerun passed all 31 workspace tests. Crapper completed scoring but its refactor failed six behavioral checks. The Guardian candidate preserved combined Fallow JSON and gate warnings, and OpenCode omitted the warning in its final summary. [Follow-up evidence](BENCHMARK-COMPARISON.md). |
| Context and reasoning | OpenCode recalled all three codes at 62,783 input tokens with the live 64K runner. A matched compaction comparison recovered 3/4 follow-up values with compaction and 4/4 without it. Direct coding tests across two seeds found a sensor validation gain with thinking enabled and increased token use on both fixtures. The OpenCode model catalog matched both live context limits. At 128K the direct gateway recalled all three new codes at 121,944 input tokens with the same residency epoch. The 128K result covers a single-turn gateway request. [Context and reasoning evidence](BENCHMARK-COMPARISON.md#near-limit-recall-at-128k). |
| Fine-tuning | The staged artifact matched the public and live digests. Two main-model and seven MTP normalization tensors matched the linked checkpoint after conversion. Three rows of the restored MTP projection matched at cosine similarity above 0.99995. All 248,077 shared tokenizer IDs and the order of 247,587 BPE merges matched. The GGUF has 243 additional IDs, and the template hashes differ. Twelve of thirteen raw count probes and four ASCII chat-template count probes matched. Decomposed Unicode used eleven more live tokens than the source tokenizer in both raw and chat paths. Full weight lineage, runtime input IDs, the exact served template and local training-runtime verification remain open. The QLoRA pilot is configured and awaits the hardware and approval gates. [Feasibility findings](FINETUNING-FEASIBILITY.md). |
| Production | The administrator applied the authorized 2 GiB AWAC recovery reserve change and verified Normal mode. HEVC drain markers stayed in place and AWAC reported zero active HEVC tickets before the context transition. The pinned 27B reached live 128K. The Windows-MCP profile now excludes `FileSystem`, and both Windows-MCP and Browse reconnected. [Rollback](ROLLBACK.md) |

The host-safe cases used the local inference route, fresh workspaces and one inference session at a time. The general guidance candidate remains isolated. The command descriptions and skill namespace guard have direct test evidence in the bounded harness. Broader deployment needs repeated correctness and security comparisons.

The offline workspace verifier also captured a failing test followed by eight passing tests during the Karpathy rerun. Independent checks confirmed the concurrency fix and caught two remaining invalid-quantity defects. The UB-mode agent chose other commands, and its implementation produced three test failures in the independent run. See the [workspace verification results](BENCHMARK-COMPARISON.md#workspace-verification-follow-up).

The baseline resumed with the pinned model at 64K after the 128K load rolled back. Tests 09 and 10 each have separate traces for the provider outage and the resumed agent run. The [test ledger](INDIVIDUAL-TEST-RESULTS/README.md) records the evaluated results.

## Resumed component checks

| Component | New evidence |
| --- | --- |
| Ponytail Lite | **PARTIAL.** Independent persistence and validation passed. AWAC interrupted the response. |
| Karpathy | **PASS for the 128K contract candidate.** Fixed concurrent overselling and invalid quantities. The matched control passed zero private checks, and the candidate passed all three. Earlier results remain separate. |
| UB-mode | **FAIL.** Sequential retry protection worked. Concurrent reservations and invalid quantities still failed, and no HTTP route was added. |
| Crapper | **PARTIAL.** Baseline scoring and complexity reduction were verified. The copy matched 24 of 36 independent cases. |
| Matt Pocock | **PARTIAL.** Verified the design and review skills in separate sessions. The combined implementation stopped during an AWAC memory-pressure hold. |
| ECC | **PARTIAL.** Both skills and project memory save and recall completed. The inventory API was incomplete and all three independent behavior checks failed. |
| UML Viewer | **PASS for offline visualization.** OpenCode invoked the real viewer and reported the four displayed dependency edges. No quality metrics were available in the fixture. |

Raw evidence for the catalog and runner comparison is in `EXECUTION-TRACES/live-opencode-catalog-64k-20261208.json`, `live-opencode-128k-transition-20261208.json` and `live-opencode-catalog-128k-20261208.json`. The observations remain separate from the original component baseline.
