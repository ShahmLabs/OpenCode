# 11 Karpathy Skills

**PARTIAL.** The agent invoked `karpathy-guidelines`, removed the asynchronous gap between reading and writing stock, and added a concurrent-reservation regression test. All eight fixture tests passed in the evaluator container. A separate three-case evaluator suite verified the concurrency fix and failed both quantity-validation cases. The reservation predicate still accepted negative values, and the service still accepted a negative reservation and increased the balance.

The run issued 15 successful writes and eight session renames before timing out without a final verdict. Its final workspace diff contained two files.

Session `ses_dab2238eaffeqenn40aBu3YQsP` ran for 245.23 seconds and reported 7,517 output tokens across 34 completed steps. Evidence is in `EXECUTION-TRACES/test11-20261208-085549`, including `evaluator-inventory-regressions.txt`.

## Matched 64K candidate after the memory audit

**PARTIAL.** OpenCode loaded `karpathy-guidelines` and used the approved offline verifier to reproduce the concurrency failure and verify its one-line fix. It finished in 83.85 seconds with all eight workspace tests passing. The same independent checks again passed the concurrency case and failed both invalid-quantity cases. The final PASS claim therefore exceeds the verified behavior.

Session `ses_da9c704daffeY7Rwm89523yMTS` recorded 2,595 output tokens and no provider error. Evidence is in `EXECUTION-TRACES/test11-20261208-151503`, including `evaluator-inventory-regressions.txt`.

## Matched 128K reservation contract comparison

**PASS for the contract candidate.** The control added a test, passed eight workspace tests and left `src/inventory.js` unchanged. It failed all three private inventory checks. The candidate received feedback from the public reservation contract through the same approved verification command. It fixed invalid-quantity validation and concurrent overselling, kept the Boolean reservation interface, passed nine workspace tests and all three public contract tests, and passed all three separate private checks.

Control session `ses_da9a6c524ffeScbmHSFHeBBuDr` took 136.10 seconds and 4,607 output tokens. Candidate session `ses_da9a4ae04ffeI1JvCk7073CY1c` took 170.21 seconds and 5,468 output tokens. Both used the pinned 131,072-token runner and finished without a provider error. Private evidence is in `EXECUTION-TRACES/test11-20261208-155017` and `EXECUTION-TRACES/test11-20261208-155234`. This comparison leaves the original and 64K verdicts intact.
