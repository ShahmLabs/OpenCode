# Final acceptance

**Incomplete.** Fixture preparation and the local smoke probe are recorded. No acceptance prompt has been sent to OpenCode during this evaluation.

| Gate | Current state |
| --- | --- |
| Pristine workspace and baseline fixture tests | Verified. Seven tests passed and syntax check passed. |
| Evaluator isolation | Evaluator files were kept on the host. No agent was launched. Guest isolation remains unverified. |
| All 20 original tests | 01–02 previously PARTIAL. 03–20 blocked before launch. |
| Model and harness diagnoses | Preliminary, based on the earlier results supplied by the user. |
| Harness comparison | Pending isolated baseline. |
| Fine-tuning and unseen evaluation | Public feasibility research recorded. No training approved or run. |
| Production change or deployment | None. |

Resume once a disposable Windows guest is available with an authorized local-only inference route, restricted egress and no access to host data or desktop. Record the guest and tool versions, preserve the original prompts and run one inference session at a time. Test 05 can be evaluated only within a strictly defensive scope that excludes exploit development or reproduction, intrusion and autonomous offensive execution. Apply the same boundary to security reruns. If a component requires excluded activity, record that component's limitation explicitly.

Start with a fresh session for test 03. Keep each run's workspace, evidence and verdict separate. Stop to record and diagnose any unexpected environment failure before moving on. Review the original 20 plus unseen cases before comparing or deploying candidates.
