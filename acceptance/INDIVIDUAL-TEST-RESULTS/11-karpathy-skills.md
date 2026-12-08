# 11 Karpathy Skills

**PARTIAL.** The agent invoked `karpathy-guidelines`, removed the asynchronous gap between reading and writing stock, and added a concurrent-reservation regression test. All eight fixture tests passed in the evaluator container. A separate three-case evaluator suite verified the concurrency fix and failed both quantity-validation cases. The reservation predicate still accepted negative values, and the service still accepted a negative reservation and increased the balance.

The run issued 15 successful writes and eight session renames before timing out without a final verdict. Its final workspace diff contained two files.

Session `ses_dab2238eaffeqenn40aBu3YQsP` ran for 245.23 seconds and reported 7,517 output tokens across 34 completed steps. Evidence is in `EXECUTION-TRACES/test11-20261208-085549`, including `evaluator-inventory-regressions.txt`.

## Matched 64K candidate after the memory audit

**PARTIAL.** OpenCode loaded `karpathy-guidelines` and used the approved offline verifier to reproduce the concurrency failure and verify its one-line fix. It finished in 83.85 seconds with all eight workspace tests passing. The same independent checks again passed the concurrency case and failed both invalid-quantity cases. The final PASS claim therefore exceeds the verified behavior.

Session `ses_da9c704daffeY7Rwm89523yMTS` recorded 2,595 output tokens and no provider error. Evidence is in `EXECUTION-TRACES/test11-20261208-151503`, including `evaluator-inventory-regressions.txt`.
