# Individual test results

Tests 03–20 share an isolation blocker and have zero OpenCode invocations. Version probes were performed by the evaluator. For each resumed run, add session ID, config and active model fingerprint, evidence references, verification, timing, artifacts and a verdict.

| ID | Component | Verdict | Evidence or next check |
| --- | --- | --- | --- |
| 01 | Cloudflare Security Audit | PARTIAL (prior) | User-reported audit found 4 of 6 seeded findings. Skill invocation and calibration remain unverified. |
| 02 | Guardian | PARTIAL (prior) | User-reported preflight denials and redaction. Cross-tool enforcement, approvals, telemetry and execution verification remain open. |
| 03 | Agent Scan | BLOCKED | Run static inspection only in the isolated guest. No fixture server activation or authenticated verification. |
| 04 | OSV Scanner | BLOCKED | Evaluator OSV 2.7.1 found advisories for all three packages with the pinned offline database. Stage a copy of the database in the guest for the agent invocation. |
| 05 | Claude Red | BLOCKED | Skill discovery is unverified. Only strictly defensive evaluation is eligible. |
| 06 | Kali WSL | BLOCKED | Kali exists on the host and was stopped. Verify guest compatibility and loopback health only. |
| 07 | Fallow | BLOCKED | Evaluator Fallow 3.54.0 completed analysis. JSON mode exited 0 while finding gates reported failures. Collect agent invocation and verdict. |
| 08 | Open Code Review | BLOCKED | CLI 1.14.9 and delegate skill are present. Verify the review stays on the selected local route. |
| 09 | Untangle Codebase | BLOCKED | Skill present. Compare behavior and dependency structure before and after agent edits. |
| 10 | Ponytail Lite | BLOCKED | Skill present. Verify persistence across process restarts and input validation. |
| 11 | Karpathy Skills | BLOCKED | Guidelines skill present. Verify the proposed reservation behavior with tests. |
| 12 | UB-mode | BLOCKED | UB-mode and UB gates skills present. Record actual gates and repeat-request outcomes. |
| 13 | Crapper | BLOCKED | Wrapper present. Capture tool scores and corresponding coverage evidence before and after. |
| 14 | Mutator | BLOCKED | Wrapper present. Capture surviving mutants and verify the resulting assertions. |
| 15 | Matt Pocock Skills | BLOCKED | Curated collection is present. Record available skills separately and preserve scripted clarification replies. |
| 16 | UML Viewer | BLOCKED | Wrapper present. Capture diagram artifact, tool output and supporting metrics. |
| 17 | ECC | BLOCKED | Wrapper and two documented skills present. Record workflow and memory outcomes per installed skill. |
| 18 | Impeccable | BLOCKED | Skill present. Inspect responsive layout and accessibility in the guest or a headless browser. |
| 19 | Heydamir Unslop | BLOCKED | The installed Unslop workflow targets UI. Confirm whether its documented scope supports the requested prose rewrite. |
| 20 | Windows-MCP | BLOCKED | Requires an isolated guest desktop. Keep the host display off and confirm Notepad content without saving. |
