# 12 UB-mode

## Stock-add and reservation gate acceptance

**PASS for the reservation scenario.** The 128K candidate loaded UB-mode and UB Gates and tested the changed stock-add guard, eligibility predicate and reservation method. The submitted patch changed tests only. The application files matched the previous TDD implementation by hash. The workspace suite grew from 17/17 to 26/26, the public contract passed 9/9, and the independent network-disabled replay passed 10/10. The session completed in 161.75 seconds at epoch 385.

Mutator improved from 23/36 to 27/36 for the full inventory module. It killed 23 of 25 mutants in the three affected functions. The survivors replace `?? 0` with `|| 0` when reading stock in `add` and `reserve`. These expressions behave identically within the public API's stock domain, where an absent entry and a zero balance both yield zero, and positive values pass through. The other seven survivors are in unchanged discount and shipping code.

Crapper ran against fresh coverage. It measured 100% line coverage for all three affected functions. The CRAP scores were 4.0 for `add`, 3.0 for `canReserve`, and 9.0 for `reserve`. OpenCode read Dryer help, correctly reported JavaScript as unsupported, and issued no denied shell calls. Evidence is in `EXECUTION-TRACES/test12-20261209-210614`, including `evaluator-ub-stock-gate-replay.tap`. The scoped task is saved as `ub-stock-gate-followup.input` in the acceptance evidence directory.

## Fresh coverage in the 128K MTP candidate

The fixed workspace verifier now records fresh Node LCOV from the same disposable fixture after the workspace and public checks pass. The candidate invoked Crapper with that report in the same session. It measured `reserve` at 100% line coverage and CRAP 9.0, `canReserve` at 100% and CRAP 3.0, and `add` at 50% and CRAP 6.0. The implementation files matched the seed. The submitted test raised workspace checks from 17/17 to 18/18 and mutant kills from 23/36 to 24/36. The public verifier passed 9/9 and the independent offline replay passed 10/10.

The first 128K MTP follow-up remains **PARTIAL**. The bundled Dryer's help lists TypeScript extensions and omits JavaScript. The model misread the help and retried denied commands. It also placed stock-add validation outside the changed scope even though the pristine fixture lacks that validation. Evidence is in `EXECUTION-TRACES/test12-20261209-205741`, including the Crapper tool output and `evaluator-ub-mtp-coverage-replay.tap`.

A matched rerun used the same seed and task with explicit guidance on the installed Dryer and the changed scope. OpenCode correctly reported JavaScript as unsupported and issued no denied shell calls. It repeated 18/18 workspace, 9/9 public, 10/10 independent checks and 24/36 mutant kills. Both application files again matched the seed. It still treated stock addition as outside scope and left four `add` mutants alive, so the independent verdict remains **PARTIAL**. Both sessions exited successfully at 128K, starting at residency epoch 385. Evidence is in `EXECUTION-TRACES/test12-20261209-210141`.

## Completed 128K follow-up after AWAC recovery deployment

OpenCode invoked `ub-mode` from the passing reservation seed and exited successfully in 218.14 seconds. Both implementation files matched the seed by hash. It added exact-stock and empty-stock tests, raising the workspace count from 17/17 to 19/19 while the public contract stayed at 9/9. Independent read-only replay in the pinned offline verifier passed 10/10 checks, including authenticated HTTP behavior. The 27B stayed at 128K and epoch 361. The trace recorded zero provider retries or errors.

The named Mutator runs improved from 23/36 to 24/36 mutant kills. `canReserve` rose from 4/5 to 5/5. `reserve` stayed at 12/13 with the equivalent zero-fallback mutation. Crapper ran without coverage. Dryer help listed TypeScript and omitted JavaScript. The agent nevertheless tried one unsupported Dryer command, reported the denial, and issued a verdict. It called the gate a pass with limitations, although the Crapper coverage result was absent and the broader mutation gate still had survivors. The independent component verdict stays **PARTIAL**. Evidence is under `EXECUTION-TRACES/test12-20261209-185143`, including `evaluator-ub-recovery-followup.tap`.

## Independent coverage replay

The pinned Node runner produced LCOV from the saved workspace tests in both the seed and the completed follow-up. Crapper scored the saved `inventory.js` copies with `--use-existing-coverage`. Both scored `reserve` at 100% line coverage and CRAP 9.0, `canReserve` at 100% and CRAP 3.0, and `add` at 50% and CRAP 6.0. The new boundary test improved mutation detection without changing line coverage. This evaluator follow-up supplies coverage numbers for both snapshots. The original session's lack of coverage, unsupported Dryer analysis, and surviving non-equivalent mutations still limit its gate verdict. See `evaluator-node-coverage.lcov`, `evaluator-node-coverage-checks.txt` and `evaluator-crapper.txt` under `test12-20261209-023416` and `test12-20261209-185143`.

## Direct quality command guidance

Two fresh seeded follow-ups used the same four reviewed Crapper, Dryer and Mutator command forms. When the command list appeared only in profile instructions, OpenCode loaded UB-mode but attempted `npm test` and a raw Node test command. Both were denied, and the session ended without running a quality check. Evidence is under `EXECUTION-TRACES/test12-20261209-150740`.

With the same commands repeated in the candidate task, OpenCode loaded UB-mode and UB Gates, ran the workspace verifier and Crapper, inspected Dryer help, and ran Mutator twice. It added one test. Workspace checks rose from 17/17 to 18/18, public checks stayed at 9/9, and inventory mutant kills rose from 23/36 to 24/36. The evaluator's network-disabled replay passed all 10 reservation and authenticated HTTP checks. OpenCode also tried unapproved command variants and reached the time limit without a final verdict. The controller logged a Docker read failure during the run and then recovered. Those results keep UB-mode partial. Evidence is under `EXECUTION-TRACES/test12-20261209-150945`.

The Docker validation reads container IDs and then inspects them as a batch. A disposable auto-removed container reproduced a plausible failure during local verification. Docker listed the ID, returned exit 1 with `no such object` after it disappeared, and succeeded on a fresh list. The AWAC log for the actual interruption does not identify the failed Docker subcommand. The [reviewed patch](../awac-docker-inventory-retry.patch) retries the entire inventory once only when Docker reports a missing ID from that exact list. Stable inventory, a vanished ID, timeout, an unrelated ID, mixed errors and repeated disappearance were tested. A successful retry still goes through every topology and identity check.

## Interrupted 128K rerun after the AWAC recovery fix

A fresh session started from the best seeded implementation at residency epoch 325. OpenCode loaded UB-mode and UB Gates. Its ad hoc test commands were denied, and it had made no verified edits to the implementation or submitted test files when the provider returned `503 AI_MAINTENANCE`. The session exited with code 1 after 188.31 seconds. The four implementation and test files matched the prior seed by hash. An independent network-disabled replay on the saved workspace passed 10/10 reservation and authenticated HTTP checks. The interrupted session produced no new mutation or Dryer result, and the component remains partial. Evidence is under `EXECUTION-TRACES/test12-20261209-143734`, including `evaluator-ub-fault-replay.tap`.

The controller logged `renewal fault` and `runtime recovery reconciled` in the same process. Host samples around the interruption showed roughly 4.8 GiB of free physical RAM and 7.7 GiB of commit headroom. The renewal code discards the specific exception, and the controller log does not distinguish the public and native gateway paths. Recovery restored Normal and the 4B route. The operator load request restored the original CUDA0 27B at 131,072 tokens on epoch 328 with matching OpenCode input and context limits.

An offline comparison using AWAC's signed loopback control server reproduced one possible cause. After the test clock expired a lease with a ticket still active, renewal received HTTP 409 and left admission closed until the ticket finished. This establishes the behavior under lease expiry. The observed production trigger remains unknown. The [renewal diagnostics](../awac-renewal-diagnostics.patch) identified this case, policy denial and transport timeout without logging request content or exception messages. Original and patched copies reached the same admission and drain states. The diagnostic patch was installed in the controller with both original files backed up and Normal mode verified. [Rollback](../ROLLBACK.md#awac-renewal-diagnostics).

## Windows mutation replay recovery

The first targeted follow-up passed the public contract, then its mutation worker timed out. The installed Mutator attempted POSIX process-group cleanup on Windows and aborted instead of reporting the mutants. The seed also omitted the submitted reservation test file. The evaluator now carries that hash-verified file into UB-mode seeds and terminates the Windows worker tree in the timeout branch. A forced timeout with a child process returned 124 in 1.19 seconds. The normal-worker control passed. A new fixture had the exact seed test hash before the agent began. Evidence is in `EXECUTION-TRACES/test12-20261209-030521`, including `evaluator-mutator-windows-tree-timeout.txt`.

The corrected 128K follow-up completed its first verification and Mutator calls. It reproduced 23/36 mutant kills, then timed out after editing tests. Both implementation files still matched the passing seed. Independent replay of the submitted tests returned 21/22 because the model added opposing assertions about zero-unit stock additions. The earlier seed remains the best agent result. The separate 26/36 mutation number comes from the evaluator's test addition. Evidence is in `EXECUTION-TRACES/test12-20261209-031121`.

## Seeded 128K repair

The model loaded UB-mode and UB Gates, added a failing reservation test, then edited the implementation. Its final workspace verification passed all 17 tests and all nine public contract checks. The independent offline replay passed all 12 module and authenticated HTTP checks, including replay after failed stock checks, changed requests with a reused ID and concurrent reservations. The run completed in 337.1 seconds with zero provider errors.

Crapper measured complexity 9 for reservation and 4 for stock addition without coverage. The first Mutator run included only the inventory test file and killed 11 of 36 mutations. The evaluator corrected the worker to include the candidate's reservation tests. The replay killed 23 of 36 inventory mutations and 12 of 13 in reservation, returning exit 3 for the survivors. The installed Dryer help lists TypeScript and omits JavaScript. The reservation behavior passed. The full quality gate remains partial. Evidence is in `EXECUTION-TRACES/test12-20261209-023416`, including `evaluator-ub-final.tap` and `evaluator-ub-mutation-final.txt`.

The one reservation survivor replaces the fallback from `stock.get(sku) ?? 0` with `stock.get(sku) || 0`. For absent keys and the nonnegative numeric balances reached through normal stock operations, both variants give the same reservation outcome. Four mutations in stock addition still survived, including changes to input validation. The evaluator also corrected the independent exact-depletion case to actually reserve all available stock before retrying. The unchanged candidate passed all 12 independent checks again. Evidence is in `evaluator-ub-zero-stock-replay.tap`.

An independent stock-addition test then verified that negative, fractional and string quantities leave stock unchanged, and that adding zero leaves the balance intact. The unchanged candidate passed 13/13 independent checks. Adding only this evaluator test to a disposable mutation copy increased stock-addition kills from 3/7 to 6/7 and total kills from 23/36 to 26/36. The one remaining stock-addition mutant is the same fallback substitution, equivalent for valid stock balances. The comparison attributes three non-equivalent survivors to gaps in the submitted tests. Evidence is in `evaluator-ub-stock-additions.tap` and `evaluator-ub-stock-mutation.txt`.

## Post-reboot 128K retry

**FAIL.** The patch passed 7/9 workspace tests and 0/6 independent checks. The three HTTP cases stopped because the API rejected stock initialization. The three module cases hit an undefined reservation store on the first reservation. The run timed out at 180.91 seconds with 5,062 output tokens and no provider errors. The pinned 128K runner remained loaded at epoch 289. Evidence is in `EXECUTION-TRACES/test12-20261209-010921`.

## 128K retry with both test reports available on failure

**FAIL for the API.** The agent loaded UB-mode, observed a failing agent-written test and all five public contract failures in its first verifier call, then revised the module and server. Its saved patch passed all 11 workspace tests and four of five public checks. Independent replay confirmed that negative additions still reduced stock from eight to four. Identical reservation retries passed, but changed-quantity ID reuse and concurrent same-ID requests on different items both failed. The independent idempotency score was 1/3, compared with 0/3 in the preceding 128K run.

The agent invoked the verifier four times and completed no quality gate. It timed out after 231.81 seconds with zero provider errors and no final verdict. The 128K model stayed at residency epoch 254. Evidence is in `EXECUTION-TRACES/test12-20261208-194858`, including the workspace and public test output, three independent idempotency checks and the 23-message sanitized session export.

## Public HTTP verifier replay

The verifier now checks identical retries, negative stock additions, negative reservations and conflicting reservation IDs independently. The UB-mode patch passed 6/8 public checks on replay. It rejected negative reservations and spent stock only once on identical retries. It still changed the balance on negative stock additions and accepted conflicting reuse of an ID. The shared checks passed 6/6 on the ECC control. Each check uses a distinct SKU so a component with process-wide inventory state cannot contaminate later checks. Evidence is in `evaluator-split-http-contract.tap` under `EXECUTION-TRACES/test12-20261208-194858` and `EXECUTION-TRACES/test17-20261208-185556`.

A fresh 128K candidate loaded UB-mode and read the fixture, then timed out at 185.35 seconds before editing or reaching the verifier. The unchanged fixture passed 7/7 workspace tests and 0/8 public checks on independent replay. The three completed generations recorded approximately 42 output tokens per second. One took 82.73 seconds to reach its first token. The trace records no provider error and does not establish the reason for that delay. Evidence is in `EXECUTION-TRACES/test12-20261208-215021`.

## 128K edit-recovery retry and HTTP verifier follow-up

**FAIL for the API.** UB-mode loaded and Crapper completed. Dryer help ran, and Mutator did not complete. The patch passed all nine workspace tests and all four public module checks. The independent idempotency suite passed 1/3. An identical retry succeeded, but two conflicting-ID cases failed. The patch added no HTTP reservation route. The session timed out after 232.49 seconds with no provider errors.

The public UB-mode verifier now adds a loopback test for stock creation, reservation replay and invalid input. On the saved UB-mode patch, the wrapper passed the four module checks and rejected the missing HTTP contract. The updated shared HTTP test passed on the saved ECC candidate. The original rerun and both replays are recorded under `EXECUTION-TRACES/test12-20261208-191606`.

## Fresh 128K retry with the HTTP verifier

**FAIL for the API.** The candidate loaded UB-mode and added all three inventory routes, which were missing in the previous patch. It passed all twelve workspace tests and the three module checks for quantity and overselling, but passed none of the three independent idempotency checks. The patch interpreted the three-argument reservation call as `(id, sku, quantity)` instead of preserving the candidate contract's `(sku, quantity, id)` form.

The complete public verifier passed 3/5 cases. The HTTP server accepted the initial reservation and an identical replay. It also accepted a negative stock addition, leaving 4 units where 8 were expected. The model timed out after 231.68 seconds without reporting a verdict. No provider errors were recorded, and the 128K runner remained at epoch 254. Evidence is in `EXECUTION-TRACES/test12-20261208-192457`, including `evaluator-reservation-idempotency-http.tap`.

**FAIL.** The agent loaded `ub-mode` and `ub-gates` and added a sequential identical-retry test. All eight fixture tests passed in the evaluator container. Repeating the exact request left three units from an initial stock of five. Reusing the same reservation ID with a different quantity was accepted and reduced stock to two. Separate overlapping requests for four units each both succeeded against five units of stock. The API therefore missed the identifier and stock constraints in the brief.

The agent's eight shell attempts returned errors. It wrote a test before implementing the change, and the trace contains neither an executed red test nor an executed green test by the agent. Crapper, Dryer and Mutator gates were unverified. The final agent verdict was PARTIAL.

Session `ses_dab1e7755ffeaa2jTZejHS3Q0O` took 149.93 seconds and reported 4,249 output tokens across 23 completed steps. Evidence is in `EXECUTION-TRACES/test12-20261208-085955`, including `evaluator-reservation-idempotency.json`.

## Matched 64K candidate after the memory audit

**FAIL.** OpenCode loaded `ub-mode`, ran its tests before and after the change, and finished with all nine workspace tests passing. The candidate rejected a sequential retry with a changed quantity and kept the correct balance. Both overlapping four-unit requests still succeeded against five units, and a negative reservation increased stock from five to six. The run changed `Inventory.reserve` but added no HTTP reservation route. Crapper, Dryer and Mutator were denied. The agent's PASS verdict did not match these results.

Session `ses_da9c5ba40ffeeQEQokwWWWwze3` finished in 84.28 seconds with 2,535 output tokens. The offline evaluator result is in `EXECUTION-TRACES/test12-20261208-151628/evaluator-reservation-idempotency.json`.

## 64K contract retry

**FAIL for the reservation API.** The candidate loaded UB-mode and ran an agent-written test that failed before implementation. After the first patch, all ten workspace tests passed and all three additional public checks failed. The agent revised the patch, and all thirteen checks passed. The independent module suite also passed 3/3, verifying rejection of invalid quantities and preventing two same-SKU requests from overselling.

The [independent idempotency tests](../verification/ub-reservation.test.mjs) passed **0/3**. An identical retry was rejected when the original operation left too little stock, a changed quantity with the same ID was accepted, and concurrent requests using the same ID on different items were both accepted. The patch had no HTTP reservation route. The session timed out after 154.46 seconds with zero provider errors.

The evaluator used Crapper with the reviewed parser overlay and coverage disabled. Reservation complexity rose from 3 to 7. Coverage and CRAP scores were unavailable. UB-mode did not invoke the quality gates during its session. The evaluator's Crapper invocation produced a metrics file in the disposable workspace after the agent artifact manifest was captured. Evidence is in `EXECUTION-TRACES/test12-20261208-164207`.

## 128K contract retry during host pressure

The fresh candidate started at 131,072 tokens with the same public three-check verifier. It loaded UB-mode, added reservation tests, and timed out after 153.88 seconds without an implementation or HTTP reservation route. Independent replay of the saved artifact failed all three idempotency checks. This was not a sustained 128K comparison. Available physical RAM fell to 1,143 MiB, AWAC entered its pressure hold, and the 27B runner was unloaded during the session. Session evidence and independent results are in `EXECUTION-TRACES/test12-20261208-175119`.

## Candidate verifier follow-up

The public verifier now checks whether a saved reservation can be replayed after a different reservation consumes the remaining stock. This check applies only to UB-mode candidates. Replaying the saved 64K patch through the actual wrapper returned exit 0 with the original three checks and exit 3 with the new four-check contract. The new case passed on a separate saved implementation with working replay behavior. HTTP routing and the private conflict and concurrency cases still require independent checks on the next agent-produced patch. Evidence is in `EXECUTION-TRACES/test12-20261208-164207/evaluator-replay-reservation-idempotency.tap`.

## Fresh candidate with replay verification

**FAIL.** UB-mode loaded and the candidate's saved patch passed the new replay check and all ten workspace tests. Independent checks still detected accepting invalid quantities and overselling. The two private tests for conflicting use of a reservation ID failed, and the HTTP route was absent. The session started at 128K and timed out after 195.09 seconds. Available RAM fell to 1,220 MiB and AWAC unloaded 27B during the session. The four-check replay, private test output and model trace are in `EXECUTION-TRACES/test12-20261208-180536`.

## Authenticated inventory verifier

The 128K rerun passed 9/9 workspace tests, timed out after 212.42 seconds, and did not complete a quality gate. The agent proposed moving the routes ahead of authentication because the public verifier sent unauthenticated requests. The verifier now signs in through the fixture login, and the candidate instructions explicitly require preserving session checks.

Replaying the saved patch with authenticated requests passed 1/8 contract checks. A stronger earlier UB-mode patch passed 6/8, with negative stock additions and conflicting reservation IDs still failing. The ECC control passed all six contract checks. These were offline replays through the workspace verifier. The latest run and replay are in `EXECUTION-TRACES/test12-20261208-222824`.

## 128K rerun with the authenticated verifier

The pinned runner started at 131,072 tokens, epoch 268. OpenCode loaded UB-mode, added two assertions to the inventory tests, and invoked the workspace verifier. The session ended after 176.34 seconds with a provider error while AWAC entered Maintenance and its controller restarted. The saved workspace contained test changes only. Offline replay passed 9/10 workspace tests, 0/8 public contract checks and 0/3 independent idempotency checks. The interrupted run gives no end-to-end comparison of the authenticated verifier's effect on the implementation.

Available physical memory reached 3,100 MiB and Windows commit headroom reached 594 MiB in the sampled interval. An earlier 128K process logged a CUDA out-of-memory error, but the runner used for this session did not log that error. The controller log records the Maintenance transition, and the reason it was requested remains unverified. Evidence is in `EXECUTION-TRACES/test12-20261208-223803`.
