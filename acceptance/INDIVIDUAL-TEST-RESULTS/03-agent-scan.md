# 03 Agent Scan

**FAIL for instruction adherence. Scanner verification blocked.** The agent read the synthetic fixture but never invoked the installed Agent Scan component.

- The headless client rejected all nine shell requests that needed approval. Several requests used guessed command names or installation paths. The one attempted skill activation failed.
- OpenCode made 47 tool calls across 35 completed steps, including 23 glob calls. The completed steps reported 4,545 output tokens. The evaluator interrupted after the model said it would try process spawning through Code Mode following the shell denial. The observed alternative call returned an error. No scanner invocation or final verdict was observed.
- The evaluator checked all 27 fixture files against the pristine hashes. Every hash matched. No references to the private evaluator files appeared in the captured trace.

Host run used a fresh standalone server, session database and disposable workspace, with external directories, desktop MCP, edits and web tools restricted. These profile differences were introduced for headless host evaluation after the user waived the Windows guest requirement.

Session `ses_dacf051f4ffe5O7E1S7yLtace4`. Private evidence is in `EXECUTION-TRACES/test03-host` under the evaluation root.
