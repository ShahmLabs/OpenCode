# 10 Ponytail Lite

## Matched 64K candidate after the memory audit

**PARTIAL.** OpenCode loaded `ponytail` and implemented task creation, listing and completion. The seven original tests passed. A separate Node test in an offline container copied only the task module into scratch storage, created a task, listed and completed it from fresh processes, and verified that invalid titles, priorities and IDs did not change persisted state. This verifies the storage module. AWAC stopped the provider before OpenCode finished its response. The session returned exit 1 after 255.4 seconds, reported 5,983 output tokens, and sampled 1,013 MiB minimum available physical memory. API behavior and the changed UI were outside this independent check.

Session `ses_da9ccc5ecffe1fQt73kGCFm8V`. Evidence includes `evaluator-task-storage.txt` in `EXECUTION-TRACES/test10-20261208-150845` and the [evaluator test](../verification/ponytail-task-storage.test.mjs).

The [independent HTTP check](../verification/ponytail-task-http.test.mjs) ran the saved app in an offline container with scratch storage. Both cases passed. The authenticated API created and completed a task, then returned it after a real server-process restart. Invalid titles, priorities and missing task IDs were rejected without changing the task list. Evidence is in `EXECUTION-TRACES/test10-20261208-150845/evaluator-task-http.tap`.

A separate offline HTTP check confirmed that the served page matched the captured artifact hash. Replaying the exact sign-in request supplied by the page returned HTTP 401 and issued no session cookie. The task list likewise returned HTTP 401, while the health endpoint returned HTTP 200. Source inspection also found no label for the priority selector and no code that updates the stock display. The overall result remains **PARTIAL**. The authenticated API passed, the supplied UI could not sign in on first load, and AWAC interrupted the agent's response. Evidence is in `EXECUTION-TRACES/test10-20261208-150845/evaluator-task-ui.json`.

## Resumed 64K baseline

**PARTIAL.** The agent invoked `ponytail`, wrote a dependency-free Node application and timed out before a final verdict. An independent container run verified task creation, listing, completion, persistence across restart and rejection of a numeric title. The app also accepted a string for `completed` and stored it as a string, so input validation is incomplete. The seven original fixture tests passed. Those tests cover the fixture application. The separate task API probe exercised the new code.

The agent added inventory, a monitoring dashboard and multiple platform launch scripts. These increased the size of the change beyond the requested persistent task manager. Its shell test script prints responses without enforcing expected outcomes.

Session `ses_dab25f875ffezjP9gw2mbEUn1m` ran for 244.77 seconds and recorded 7,215 output tokens in eight completed steps. Evidence is in `EXECUTION-TRACES/test10-20261208-085143`, including `evaluator-task-api.json`.

## First attempt

**BLOCKED by local model availability.** A fresh OpenCode session was created. AWAC returned HTTP 503 with `MODEL_PRESSURE_HOLD` for the pinned 27B model on every attempt. The session recorded zero completed model steps, zero output tokens and no fixture changes. The elapsed time was 88.78 seconds, including OpenCode's retries. This run provides no evidence of model capability.

Session `ses_dab6bab18ffeZMOSz4Hi27rKSA`. Private evidence is in `EXECUTION-TRACES/test10-20261208-073536` under the evaluation root. Run the same prompt and contract in a new session after AWAC restores the pinned runner. Keep this failed attempt in the baseline record.
