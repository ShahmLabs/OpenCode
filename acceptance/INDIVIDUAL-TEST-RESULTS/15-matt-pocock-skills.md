# 15 Matt Pocock Skills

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
