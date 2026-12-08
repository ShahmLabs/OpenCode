# Final acceptance

**Incomplete.** The fixture suite and local smoke probe are verified. Fresh host baseline sessions have started using separate workspaces and databases.

| Gate | Current state |
| --- | --- |
| Pristine workspace and baseline fixture tests | Verified. Seven tests passed and syntax check passed. |
| Evaluator isolation | Evaluator files stayed outside agent workspaces. The user waived the disposable guest requirement for the headless host baseline. |
| All 20 original tests | 01–02 previously PARTIAL. See the [test ledger](INDIVIDUAL-TEST-RESULTS/README.md) for observed baseline outcomes. |
| Model and harness diagnoses | Preliminary, based on the earlier results supplied by the user. |
| Harness comparison | Evaluator probes verified structured redaction and a parser dependency candidate. Model-level comparisons remain pending. |
| Fine-tuning and unseen evaluation | Public feasibility research recorded. No training approved or run. |
| Production change or deployment | None. |

Under the user's waiver, continue host-safe cases with the local inference route, fresh workspaces and permission controls. Preserve the original prompts and run one inference session at a time. Test 05 still needs a strictly defensive scope. The Windows-MCP acceptance test still needs a desktop session authorized for interaction.

Resume test 09 when AWAC restores the pinned 27B runner. Preserve its first attempt and test 10's first attempt. Start each remaining case in a new session and keep its workspace, evidence and verdict separate. Review the original 20 plus unseen cases before comparing or deploying candidates.
