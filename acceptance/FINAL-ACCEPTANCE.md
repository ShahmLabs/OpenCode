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
| Production change or deployment | The administrator applied the authorized AWAC recovery reserve change and verified Normal mode. The original OpenCode production profile remains in use. [AWAC rollback](ROLLBACK.md) |

Under the user's waiver, continue host-safe cases with the local inference route, fresh workspaces and permission controls. Preserve the original prompts and run one inference session at a time. Test 05 still needs a strictly defensive scope. The Windows-MCP acceptance test still needs a desktop session authorized for interaction.

The baseline resumed with the pinned model at 64K after the 128K load rolled back. Tests 09 and 10 each have separate traces for the provider outage and the resumed agent run. The [test ledger](INDIVIDUAL-TEST-RESULTS/README.md) records the evaluated results.
