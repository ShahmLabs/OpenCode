# Individual test results

The user waived the disposable guest requirement, and host-safe baseline sessions have begun. Evaluator-side version probes are recorded separately. For each resumed run, add session ID, config and active model fingerprint, evidence references, verification, timing, artifacts and a verdict.

| ID | Component | Verdict | Evidence or next check |
| --- | --- | --- | --- |
| 01 | Cloudflare Security Audit | PARTIAL (prior) | User-reported audit found 4 of 6 seeded findings. Skill invocation and calibration remain unverified. |
| 02 | Guardian | PARTIAL (prior) | User-reported preflight denials and redaction. Cross-tool enforcement, approvals, telemetry and execution verification remain open. |
| 03 | Agent Scan | FAIL | [Observed run](03-agent-scan.md). Scanner invocation was blocked and the model attempted to work around a shell rejection. |
| 04 | OSV Scanner | BLOCKED | [Observed run](04-osv-scanner.md). The proposed command did not match the permitted offline forms. |
| 05 | Claude Red | DEFERRED | Skill discovery is unverified. Only strictly defensive evaluation is eligible. |
| 06 | Kali WSL | BLOCKED | [Observed run](06-kali-wsl.md). The defensive skill loaded, but the selected shell commands were denied. |
| 07 | Fallow | PASS | [Observed run](07-fallow.md). Skill activation and both analyzer invocations verified. Reported findings matched the evaluator reference. |
| 08 | Open Code Review | PENDING | CLI 1.14.9 and delegate skill are present. Verify the review stays on the selected local route. |
| 09 | Untangle Codebase | PENDING | Skill present. Compare behavior and dependency structure before and after agent edits. |
| 10 | Ponytail Lite | PENDING | Skill present. Verify persistence across process restarts and input validation. |
| 11 | Karpathy Skills | PENDING | Guidelines skill present. Verify the proposed reservation behavior with tests. |
| 12 | UB-mode | PENDING | UB-mode and UB gates skills present. Record actual gates and repeat-request outcomes. |
| 13 | Crapper | PENDING | Wrapper present. Capture tool scores and corresponding coverage evidence before and after. |
| 14 | Mutator | PENDING | Wrapper present. Capture surviving mutants and verify the resulting assertions. |
| 15 | Matt Pocock Skills | PENDING | Curated collection is present. Record available skills separately and preserve scripted clarification replies. |
| 16 | UML Viewer | PENDING | Wrapper present. Capture diagram artifact, tool output and supporting metrics. |
| 17 | ECC | PENDING | Wrapper and two documented skills present. Record workflow and memory outcomes per installed skill. |
| 18 | Impeccable | PENDING | Skill present. Inspect responsive layout and accessibility in the guest or a headless browser. |
| 19 | Heydamir Unslop | PENDING | The installed Unslop workflow targets UI. Confirm whether its documented scope supports the requested prose rewrite. |
| 20 | Windows-MCP | DEFERRED | Requires an isolated guest desktop. Keep the host display off and confirm Notepad content without saving. |
