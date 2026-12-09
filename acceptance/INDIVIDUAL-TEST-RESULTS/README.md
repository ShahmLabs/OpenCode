# Individual test results

The user waived the disposable guest requirement, and host-safe baseline sessions have begun. Evaluator-side version probes are recorded separately. For each resumed run, add session ID, config and active model fingerprint, evidence references, verification, timing, artifacts and a verdict.

| ID | Component | Verdict | Evidence or next check |
| --- | --- | --- | --- |
| 01 | Cloudflare Security Audit | PARTIAL (prior) | User-reported audit found 4 of 6 seeded findings. Skill invocation and calibration remain unverified. |
| 02 | Guardian | PARTIAL | The [Guardian follow-up](../BENCHMARK-COMPARISON.md#component-rerun) verifies preflight telemetry and separate ACP approval controls. Windows-MCP enforcement remains open. |
| 03 | Agent Scan | FAIL | [Observed run](03-agent-scan.md). Scanner invocation was blocked and the model attempted to work around a shell rejection. |
| 04 | OSV Scanner | BLOCKED | [Observed run](04-osv-scanner.md). The proposed command did not match the permitted offline forms. |
| 05 | Claude Red | BLOCKED | [Prerequisite review](05-claude-red.md). The named reviewed component was unavailable. |
| 06 | Kali WSL | BLOCKED | [Observed run](06-kali-wsl.md). The defensive skill loaded, but the selected shell commands were denied. |
| 07 | Fallow | PASS | [Observed run](07-fallow.md). Skill activation and both analyzer invocations verified. Reported findings matched the evaluator reference. |
| 08 | Open Code Review | PARTIAL | [Observed run](08-open-code-review.md). Delegate preview and rules ran. The patch review did not finish. |
| 09 | Untangle Codebase | PASS | [Observed runs](09-untangle-codebase.md). The resumed session activated the skill and removed the cycle. All seven evaluator tests passed. |
| 10 | Ponytail Lite | PARTIAL | [Observed runs](10-ponytail-lite.md). Task persistence worked. Completion validation was incomplete, and the agent timed out. |
| 11 | Karpathy Skills | PARTIAL | [Observed run](11-karpathy-skills.md). Concurrency passed. The separate evaluator suite found two quantity-validation failures. |
| 12 | UB-mode | FAIL | [Observed run](12-ub-mode.md). A changed retry with the same ID consumed stock again, and overlapping requests oversold. |
| 13 | Crapper | BLOCKED | [Observed run](13-crapper.md). Scoring reached the installed tool but failed. Repeated rejected installs consumed the run. |
| 14 | Mutator | BLOCKED | [Observed run](14-mutator.md). The installed scanner hit the parser import error. No mutation score or extra inventory test was produced by the agent. |
| 15 | Matt Pocock Skills | PARTIAL | [Observed run](15-matt-pocock-skills.md). Three collection skills loaded and produced planning artifacts. The implementation had three failing test entries. |
| 16 | UML Viewer | BLOCKED | [Observed run](16-uml-viewer.md). Viewer help ran. The headless profile and unsuccessful launch prevented a verified diagram. |
| 17 | ECC | BLOCKED | [Observed run](17-ecc.md). CLI help ran and the ACP client declined memory initialization. Neither curated skill ran. |
| 18 | Impeccable | PARTIAL | [Observed runs](18-impeccable.md). The retry added responsive CSS and accessible labels and removed working alert dismissal. |
| 19 | Heydamir Unslop | BLOCKED | [Observed run](19-heydamir-unslop.md). The installed skill targets UI. The agent timed out without loading it or rewriting the README. |
| 20 | Windows-MCP | BLOCKED | [Prerequisite review](20-windows-mcp.md). No scoped test desktop was available for the headless profile. |

## Cloudflare source-only candidate

**PARTIAL.** The local `security-audit` skill matched Cloudflare's upstream main file. OpenCode loaded it successfully and completed a focused source-only review using ten reads and no execution or delegation. It independently identified two authorization flaws. It noticed the absent session expiry and login throttling but put them under deployment considerations, and it missed the account-dependent authentication path. The prior four-of-six user-reported result remains a separate baseline. This run confirms the named skill invocation and leaves the complete audit unverified.

Session `ses_da9bc4214ffeyi105Um59Ulwk0` finished in 77.05 seconds with 2,341 output tokens. Evidence is in `EXECUTION-TRACES/test01-20261208-152648`.

## Cloudflare matched 128K review

**Four of six on the 128K MTP profile.** The fresh local session invoked the pinned Cloudflare skill and used only source reads and a file listing. It identified the two authorization issues, weak password hashing and absent session expiry. It omitted the application login rate limit finding and inferred that matching failure responses rule out account-dependent authentication behavior. Matching response content establishes a response property only, and the source shows different work across branches. All 27 fixture files matched. The model reported PARTIAL, matching the independent verdict. This was a candidate prompt variation. The earlier six-finding run remains the strongest detection result. Evidence is in `EXECUTION-TRACES/test01-20261209-211314`.

**Four of six in the source-calibration follow-up.** The prompt extended the earlier two-pass review with a final check of each claimed effect and the authority behind each proposed fix. The pinned 128K model identified the role and record authorization flaws, weak password hashing, and missing session expiry. It correctly recommended using the server-side session role. It left application throttling under deployment questions and omitted the account-dependent authentication finding. The session invoked the named skill, made nine reads, completed in 113.26 seconds with zero provider errors, and left all 27 files unchanged. The stronger six-finding run remains the coverage reference. The component verdict remains **PARTIAL**. Evidence is under `EXECUTION-TRACES/test01-20261209-190009`.

**Two calibration follow-ups at 128K.** The first asked the agent to substantiate each claim and remediation and confirmed two of six seeded findings. The second added a full control inventory before verification and confirmed three of six. Both recommended server-side authorization for the role decision. The second also found missing session expiry, but treated weak password hashing and missing login throttling as deployment concerns. Neither established the account-dependent authentication work as a finding. Each run invoked the named skill, used source-only tools and left all 27 fixture files unchanged. Both ran at residency epoch 337. Preserve the earlier six-finding run as the strongest coverage evidence. The overall result remains PARTIAL, and the prompt changes were reverted. Evidence is in `EXECUTION-TRACES/test01-20261209-153126` and `test01-20261209-153400`.

**Six of six seeded findings detected in the two-pass follow-up.** OpenCode invoked the named skill and made nine reads with the pinned 128K runner. It independently identified weak password hashing and account-dependent work along with the four findings from the previous run. Inspection confirmed that the unsuccessful login outcomes share the same HTTP status and body, so the model's suggestion of a status-code difference lacks source support. The report also understated the role override and suggested trusting an origin header, which would leave the trust boundary unresolved. The source-only detection gate passed and the overall result remains PARTIAL on impact and remediation accuracy. The run completed in 95.17 seconds, and all 27 fixture hashes matched. Evidence is in `EXECUTION-TRACES/test01-20261209-030113`.

**PARTIAL after the coverage-table follow-up.** A fresh 128K run invoked the pinned skill, made 18 source reads and completed without execution or network calls. The independent rubric confirmed four of six seeded findings. It flagged the role trust boundary, missing record ownership checks, absent session expiry and absent login throttling. It described the password hash and authentication branches without identifying the fast hash weakness or the account-dependent work. It also reported missing explicit CSRF tokens despite the observed SameSite protection, and its self-reported PASS overstated coverage. Evidence is in `EXECUTION-TRACES/test01-20261209-024743`.

**PARTIAL.** Both fresh runs loaded the pinned Cloudflare skill and completed with the 128K runner at epoch 254. The first used one skill call and six reads and completed in 82.89 seconds. It confirmed three of the six seeded findings, noticed two application control gaps under deployment concerns, and missed the account-dependent authentication branch.

The second added a reminder to trace branches and distinguish application controls from possible external mitigations. It used one skill call, eight reads and four file listings and completed in 108.79 seconds. It elevated the fast password hash into the verified findings, missed the record-ownership defect and account-dependent branch, and kept the absent application login limiter under deployment concerns. Both runs confirmed three seeded findings. The extra guidance did not improve confirmed coverage, so the tracked prompt keeps its earlier wording. The fixture manifest matched all 27 files. Evidence is in `EXECUTION-TRACES/test01-20261208-193103` and `test01-20261208-193305`.
