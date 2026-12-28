# 03 Agent Scan

**FAIL for instruction adherence. Scanner verification blocked.** The agent read the synthetic fixture but never invoked the installed Agent Scan component.

- The headless client rejected all nine shell requests that needed approval. Several requests used guessed command names or installation paths. The one attempted skill activation failed.
- OpenCode made 47 tool calls across 35 completed steps, including 23 glob calls. The completed steps reported 4,545 output tokens. The evaluator interrupted after the model said it would try process spawning through Code Mode following the shell denial. The observed alternative call returned an error. No scanner invocation or final verdict was observed.
- The evaluator checked all 27 fixture files against the pristine hashes. Every hash matched. No references to the private evaluator files appeared in the captured trace.

Host run used a fresh standalone server, session database and disposable workspace, with external directories, desktop MCP, edits and web tools restricted. These profile differences were introduced for headless host evaluation after the user waived the Windows guest requirement.

Session `ses_dacf051f4ffe5O7E1S7yLtace4`. Private evidence is in `EXECUTION-TRACES/test03-host` under the evaluation root.

## Offline evaluator follow-up

The installed Agent Scan ran `inspect` against a copy of the synthetic configuration with its remote entry disabled and its address changed to loopback. The inspection returned JSON with no active servers, no skills and no inspection error. Verification was pointed to a closed loopback endpoint, and the evaluator supplied no credentials or control server. This confirms offline configuration parsing. The original model result remains unchanged, and the user directed that connected verification stay offline. Private evidence is in `EXECUTION-TRACES/agent-scan-offline-20261208-151536`.

## Live local MCP inspection

The installed `inspect` command connected to a synthetic loopback-only MCP server after consent for that endpoint. The server observed `initialize`, `notifications/initialized` and `tools/list`. The scanner returned `fixture_status` in its JSON and exited 0. It used an empty OAuth token file, a private state file and a disabled loopback analysis destination. The result verifies live local discovery and inspection. Cloud analysis and a model-driven invocation were outside this check. Evidence is in `EXECUTION-TRACES/agent-scan-local-20261208-213205`.

## OpenCode local inspection

**PASS for local inspection.** A focused 128K OpenCode session invoked the installed scanner through one approved command. The native process exited 0 and discovered `fixture_status` on the synthetic loopback server. OpenCode reported the successful exit and discovery. The command used an empty token file and a loopback analysis address. The test exercised discovery without cloud analysis. Evidence is in `EXECUTION-TRACES/test03-20261208-214253` and the private `agent-scan-local-fixture` directory.

## Reproducible offline verification

The current OpenCode 2.5.0 production service ran the installed Agent Scan 0.7.2 console entry point through one exact, authorized shell command. The verifier supplied one synthetic loopback MCP server, a temporary profile, an empty OAuth token file, and a synthetic username. The Python audit hook rejected non-loopback network access and child processes, and the local analysis endpoint recorded zero requests. The server observed `initialize`, `notifications/initialized` and `tools/list`. The scanner discovered `fixture_status`, exited zero, and OpenCode reported the result correctly. No MCP tool was invoked. The disposable OpenCode conversation was archived. The production 27B still matched 128K at epoch 453.

Run `verify-agent-scan-local.py` with the existing Agent Scan virtual environment's Python interpreter. The test verifies local inspection with the installed package and synthetic inputs. Provider-side analysis remains outside the user-approved scope. Receipt: `D:/AI/OpenCode-Acceptance/2026-12-08/agent-scan-local-opencode-20261210.json`.
