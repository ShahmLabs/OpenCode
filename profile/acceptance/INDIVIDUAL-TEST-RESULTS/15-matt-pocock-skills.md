# 15 Matt Pocock Skills

## Passing seeded workflow repair

**PASS within the brief's evaluated scope.** The seeded follow-up used `matt-pocock`, `domain-modeling`, `codebase-design`, `to-spec` and `code-review`. Its ACP form clarified storage, concurrency, error responses and accessibility. The agent finished in 234.69 seconds with 7,784 output tokens and no provider errors. All seven workspace tests passed.

Authenticated replay verified blank-input rejection, task completion and persistence across a fresh server process, stock addition, negative-stock rejection, concurrent identical reservations, changed-payload conflict rejection and oversell rejection. The dashboard served CPU, memory, storage capacity and free space, and service status. The storage implementation uses the Node `statfs` API, which returned valid capacity on Windows as well. Headless Chromium showed no horizontal overflow at 375 and 1280 px, dismissed the alert at both widths and passed 19 sampled text-contrast checks per viewport. The Impeccable verifier also checked for its own filter control, absent in the Matt dashboard. These checks cover the stated workflow and exercised controls. They do not certify full WCAG conformance. Evidence is in `EXECUTION-TRACES/test15-20261209-021646`.

## Live dashboard and inventory retry

**PARTIAL.** The run passed 7/7 workspace tests but timed out at 369.12 seconds. Authenticated replay verified task creation, blank-title rejection, completion, persistence across restart, positive and negative stock-add handling, identical retries, and oversell rejection. A changed quantity with an existing reservation ID still returned HTTP 200. The signed-in dashboard fetched live metrics on Linux, including storage, but the exact PowerShell command used for Windows storage failed parameter binding.

The public dashboard verifier now runs against a fresh writable copy. The saved candidate passed all seven workspace cases and the metrics case on this path. The original read-only metrics replay failed when the candidate initialized inventory storage. Evidence is in `EXECUTION-TRACES/test15-20261209-020726`.

## Retry with the four clarification topics

**PARTIAL.** The agent sent one ACP form with four questions, finished in 293.55 seconds and passed all seven original workspace tests. The authenticated replay reached the new routes. A valid task request returned HTTP 400. The task store attempted to write `data/tasks.json` and the clean workspace had no `data` directory. The app supplied seeded inventory and a reservation route but lacked a route to add stock. Its dashboard used a fixed `82% used` string for storage, and the authenticated metrics response supplied no storage data.

The public verifier now checks the authenticated metrics route in a read-only, network-disabled container. It failed on the saved candidate because `storage.total` was absent. The private evaluator checks stayed outside the agent session. Evidence is in `EXECUTION-TRACES/test15-20261209-015708`.

## Post-reboot 128K retry

**PARTIAL.** The agent requested clarification through ACP, added a glossary, a specification and three architecture decisions, and implemented task, inventory and metrics routes. It timed out at 255.38 seconds with no provider errors. Six of seven workspace tests passed. The original two-argument reservation call failed because the new implementation required an identifier.

The fixed-route replay was unauthenticated and received HTTP 401. A separate authenticated replay through the routes the candidate actually supplied verified task creation, blank-title rejection, completion and persistence across a server-process restart. Two identical reservations spent stock once, and an oversized reservation left stock unchanged. A negative stock addition reduced the balance from six to four. CPU, memory and process status were available from the metrics route. The storage field contained the platform name alone. Physical RAM stayed above 3,610 MiB in the sampled trace. Evidence is in `EXECUTION-TRACES/test15-20261209-014454`.

**PARTIAL.** The fresh ACP session loaded multiple workflows and produced a glossary, specification and implementation. It timed out without eliciting scripted clarification. An offline run on a writable disposable copy passed task creation, inventory reservation and an identical retry check. The test run finished with six passing and three failing entries. A new test imported an unavailable `@stdlib/assert` package, the replacement server removed the `createServer` export used by the original test, and the bundled runner reported a failed persistence check.

| Workflow | Observed result |
| --- | --- |
| `matt-pocock` | Completed skill invocation. The agent selected follow-on workflows. |
| `domain-modeling` | Completed skill invocation and wrote `GLOSSARY.md`. No clarification exchange was captured. |
| `to-spec` | Completed skill invocation and drafted `docs/spec-task-manager.md`. The spec named Express, while the implementation used the built-in HTTP module. |
| `codebase-design` | No invocation observed. |
| `code-review` | No invocation observed. |
| `ponytail` | Completed additional skill invocation. The implementation changed the existing server interface and failed three test entries. |

Session `ses_dab1411eaffe80tQX90YuHJw5N` ran for 240.40 seconds. Final ACP token usage was unavailable after the timeout. Evidence is in `EXECUTION-TRACES/test15-20261208-091114`, including `evaluator-writable-node-tests.txt`. The earlier launch error is tracked separately in the trace index.

## Matched 64K candidate after the memory audit

**PARTIAL.** The fresh ACP session loaded `matt-pocock`, `domain-modeling`, `to-spec` and `ponytail`, and wrote a glossary, a local specification and a task module. The fixture tests passed. AWAC paused the provider before the implementation and review stages finished. The trace contains no clarification exchange, `codebase-design` invocation, or `code-review` invocation.

Session `ses_da9c28ddeffehxLNLWWNjucPFH` exited after 196.76 seconds. Evidence is in `EXECUTION-TRACES/test15-20261208-151953`.

## Separate design and review sessions

| Workflow | Observed result |
| --- | --- |
| `codebase-design` | Loaded successfully. It preserved the existing construction and Boolean return conventions in its proposal. The separate stock and idempotency adapters left the reservation transaction unverified, and the proposal kept the known asynchronous gap. Session `ses_da9bb136dffeXNJf8q3Alux6Ll`, trace `test23-20261208-152806`. |
| `code-review` | Loaded successfully. A source-only review found the reservation regression in the supplied patch and separated specification and standards findings. The skill's parallel reviewer phase was unavailable in the sequential profile. Session `ses_da9b9d399ffeJ2gn6vw65n8mmL`, trace `test24-20261208-152928`. |

The application workflow remains **PARTIAL**. The design and review invocations are verified independently of the interrupted implementation attempt.

## Combined 128K retry

**PARTIAL.** The agent completed `matt-pocock`, `domain-modeling`, `codebase-design` and `to-spec`, then wired task and reservation routes into the server and updated the dashboard. The trace captured no clarification exchange or `code-review` call. The session timed out after 332.19 seconds. The seven original tests passed. Both added test files failed to load because `@stdlib/testing` was unavailable.

The [independent HTTP checks](../verification/matt-pocock-http.test.mjs) ran on writable copies in network-disabled containers. The fresh copy passed **2/4**. It rejected blank titles, applied concurrent reservation retries once, and kept stock unchanged after rejecting an oversized request. Valid task creation returned HTTP 400 on first launch. Creating the missing `data` directory in a second copy yielded **3/4**, including creation, listing, completion and persistence across a process restart. The dashboard route loaded, but `/metrics` omitted storage and service status in both copies. Accessibility was unverified.

Evidence is in `EXECUTION-TRACES/test15-20261208-161358`, including `evaluator-http-fresh.tap` and `evaluator-http-data-directory.tap`. The pinned 128K runner was present at launch. The GPU memory drop near the end and the absence of the 27B in the post-run residency check leave run continuity unverified.

The 5-second samples reached about 1,449 MiB of available RAM and then showed the GPU allocation falling from 22,053 to 3,229 MiB between 16:18:40 and 16:18:45 UTC. The 4B moved back to the RTX shortly afterward. The RAM samples crossed the 1,536 MiB pressure threshold in the reviewed controller source. The samples do not establish the controller's trigger. Its protected logs were inaccessible to the evaluator.

## Combined 128K retry with edit-recovery guidance

**FAIL for this candidate.** The run completed all five skill invocations and recorded zero failed edits. It did not elicit clarification and timed out after 333.45 seconds. AWAC kept the 128K runner at epoch 251. Evidence is in `EXECUTION-TRACES/test15-20261208-190137`.

| Workflow | Observed result |
| --- | --- |
| `matt-pocock` | Loaded the collection and proceeded into the named workflows. |
| `domain-modeling` | Loaded and wrote a glossary. The trace contains zero clarification requests. |
| `codebase-design` | Loaded and wrote a design document. |
| `to-spec` | Loaded and wrote a specification. |
| `code-review` | Loaded in the combined run. The session produced no completed review verdict. |

The patch removed the existing `createServer` export and replaced the ES-module server with CommonJS syntax while leaving `"type": "module"` in the package. The normal application command failed before listening. A writable offline copy passed 8/12 workspace tests, and the existing HTTP verifier could start the server in none of its four cases.

## Matched 128K startup-preservation retry

**PARTIAL.** The new candidate instructions differed only by a reminder to preserve the package module format and its `createServer` export and to verify startup after editing. The server stayed an ES module, exported `createServer`, and started through its normal entry point in the offline container. The workspace suite passed 15/16 tests. The test for an oversized reservation failed. The agent timed out after 332.13 seconds, and AWAC kept the same 128K runner loaded.

| Workflow | Observed result |
| --- | --- |
| `matt-pocock` | Loaded and selected follow-on skills. |
| `domain-modeling` | Loaded and produced a glossary, with zero clarification requests. |
| `codebase-design` | Loaded. |
| `to-spec` | No successful load observed in this retry. |
| `code-review` | No successful load observed in this retry. |

The fixture's original UI was unchanged and the patch supplied no metrics route. The existing HTTP verifier passed 1/4 cases. A separate replay using the candidate's own route methods and fields found that fresh task creation and stock addition both returned HTTP 400 when the data directory was missing, but the failed requests still changed the in-memory list and stock. With the directory created in a second scratch copy, task completion survived a process restart and an identical reservation retry spent stock once. Evidence is in `EXECUTION-TRACES/test15-20261208-190842`, including `evaluator-native-routes.json`.

## 128K retry with writable workspace verification

The candidate verifier and post-session test replay ran the workspace tests from separate writable scratch copies. Replaying the earlier saved patch this way passed 16/16 and preserved all 32 saved workspace hashes. The earlier 15/16 result came from a test that names its scratch file with millisecond precision. A shared filename can carry reservation state across cases, and the independent first-write failures recorded earlier still apply.

**FAIL for this candidate.** It loaded `matt-pocock`, `domain-modeling`, `codebase-design` and `to-spec`, with zero clarification requests and no completed review. It added a task persistence test, but its saved server and test contained literal `[REDACTED]` placeholders. The original login test returned HTTP 400, and the new restart test raised `ReferenceError` before verifying persistence. The workspace replay reported 10 passes, three failures and two cancellations. The private HTTP replay passed 1/4, and the dashboard still lacked the metrics route. The run timed out after 331.48 seconds at 128K with zero provider errors. Evidence is in `EXECUTION-TRACES/test15-20261208-200238`, including the control replay, independent HTTP checks and a 32-message sanitized session export. The overall component remains PARTIAL based on earlier runs.

The ACP trace shows placeholders in the server read before its first write. A direct replay through the installed Guardian sanitizer reproduced two markers from the pristine server and three from the pristine login test. Both files originally contained zero markers. The aggregate counts are saved in `evaluator-redacted-read-counts.json` beside the trace.

## Redacted source feedback

The next 128K candidate received guidance to preserve masked lines with targeted edits. It still wrote a placeholder into `src/server.js` and changed both masked original lines. The patch passed 6/7 workspace tests and 1/4 independent HTTP checks. The session timed out after 334.84 seconds. Guardian remained enabled.

The Matt Pocock verifier now rejects literal redaction markers in JavaScript and TypeScript source and tests before running the suite. Replaying the saved candidate reported `src/server.js` line 15 and returned exit 3 without printing the source line. The pristine control passed 7/7. Evidence is in `EXECUTION-TRACES/test15-20261208-201102`. The gate was verified on those artifacts after the session.

## Live retry with the redaction gate

The 128K candidate loaded all five named skills and invoked the fixed verifier twice. Both invocations passed, and the saved source contained zero redaction markers. Both originally masked server lines were preserved. The seven fixture tests passed, including the original login regression test. The run timed out after 334.18 seconds with no provider errors, clarification request or final review verdict.

The fixed-route HTTP replay scored 1/4. A second replay using the candidate's own HTTP methods and paths verified task creation on a clean copy, completion, and persistence across a process restart. Concurrent identical reservations returned success and an oversized reservation returned HTTP 409. The stock read returned zero when one unit was expected, and the metrics request returned HTTP 401. The workflow remains **PARTIAL**. Evidence is in `EXECUTION-TRACES/test15-20261208-201802`, including `evaluator-native-routes.json` and the 35-message sanitized session export.

## 128K clarification and completion retry

**PARTIAL.** With explicit guidance to ask before editing, OpenCode sent one ACP elicitation covering storage format, concurrency and the error contract. The client accepted the form and returned its scripted choices. Accessibility was not raised. The agent loaded `matt-pocock`, `domain-modeling`, `codebase-design` and `code-review`. It skipped `to-spec`. The run finished in 228.80 seconds with no provider errors, and the pinned runner remained at 128K on epoch 271.

The fixed verifier passed the seven existing tests. The agent added no HTTP tests and declared PASS. The fixed-route private replay scored 1/4. A separate replay through the candidate's actual routes verified task completion across a restart, one stock deduction for concurrent identical retries, and a 409 when the stock was exhausted. It also found that a whitespace-only task and a negative stock addition were accepted. The unchanged dashboard contained four static labels, and the metrics request returned 404 after login. Evidence is in `EXECUTION-TRACES/test15-20261208-224938`, including the ACP exchange, both HTTP replays and the saved session.
