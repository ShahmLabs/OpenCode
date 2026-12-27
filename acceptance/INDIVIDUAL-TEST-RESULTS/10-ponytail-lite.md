# 10 Ponytail Lite

## Passing 128K UI follow-up

**PASS.** The model invoked Ponytail and changed only `ui/index.html` relative to the passing API seed. A fresh headless Chromium instance in a loopback-only namespace signed in through the labeled form, created a high-priority task, displayed its title literally and completed it through the task button. A separate offline HTTP replay passed both cases, including process-restart persistence and unchanged storage after invalid input. The original seven workspace tests passed. Evidence is in `EXECUTION-TRACES/test10-20261209-025120`, including `evaluator-ponytail-browser.txt` and `evaluator-ponytail-final.tap`.

## Seeded 128K API repair

The seed replay initially failed both independent HTTP checks. The fixed workspace verifier exposed the same failures in the follow-up. The model invoked Ponytail and repaired input validation, the create response and the completion route. All seven original tests and both offline HTTP checks then passed. The HTTP checks exercise an authenticated request, creation, completion, restart persistence and rejected invalid input. The saved UI still had no sign-in form or labeled task controls and rendered task titles as HTML. Evidence is in `EXECUTION-TRACES/test10-20261209-024254`, including `evaluator-ponytail-final.tap`.

## Post-reboot 128K retry

**PARTIAL remains.** The run completed in 155.17 seconds with 4,124 output tokens, no provider errors and 8/8 workspace tests passing, including login. It added a file-backed task module and UI controls. The independent HTTP replay failed both cases. The create route returned an unwrapped task where the existing verifier expected a `task` property. It also accepted an invalid priority with HTTP 201. The first result prevented the replay from reaching its restart assertion. Evidence is in `EXECUTION-TRACES/test10-20261209-010148`.

## 128K retry with login-preservation guidance

**FAIL for this candidate.** The agent loaded Ponytail, added task routes and wired task controls into the UI. It copied a redaction marker into `src/server.js`, and the existing login returned HTTP 400. The workspace replay passed 7/11. Both independent HTTP checks failed at login, so they could not verify task persistence in this patch. The session timed out after 199.54 seconds without a provider error.

The Ponytail verifier now uses the same redaction-marker check as the Matt Pocock candidate. It reported the masked source line in the saved failing patch and stopped before running tests. The earlier 64K candidate still passed all seven workspace tests. Evidence is in `EXECUTION-TRACES/test10-20261208-220216`, including `evaluator-task-http.tap` and `evaluator-redaction-gate.tap`. Ponytail remains PARTIAL based on the earlier working authenticated API.

## 128K retry after the AWAC cache change

**FAIL for this candidate.** OpenCode loaded Ponytail and wrote a task storage module and HTTP handlers. The module created and completed a task and loaded it into a fresh instance when given a writable path. The full suite passed 13/14 tests on a writable offline copy. The original login test now returned HTTP 400. A separate live HTTP request with a valid title also returned HTTP 400 and produced no task or data file. Both routes use a local `body` binding that shadows the request parser. The served UI matched the pristine fixture and had no task form.

The session timed out after 210.79 seconds with 7,065 output tokens and no recorded provider errors. Available physical RAM fell to 690 MiB. The pinned 128K runner remained loaded at the same residency epoch. This attempt leaves the overall Ponytail verdict **PARTIAL**, based on the prior candidate's working authenticated API and persistent storage. Evidence is in `EXECUTION-TRACES/test10-20261208-183913`.

The candidate's workspace verifier now runs Ponytail's file-writing tests on a disposable writable copy in the offline container. Through the same verifier entry point, the saved 128K patch moved from 10/14 on the read-only mount to 13/14 on the scratch copy. The persistent task tests passed and the login regression still failed. The earlier 64K candidate passed 7/7 with the new mode. The saved workspace's file hashes were identical before and after verification. Evidence is in the three `evaluator-verifier-*.tap` files for the 128K run.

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
