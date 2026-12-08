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
