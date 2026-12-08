# 12 UB-mode

**FAIL.** The agent loaded `ub-mode` and `ub-gates` and added a sequential identical-retry test. All eight fixture tests passed in the evaluator container. Repeating the exact request left three units from an initial stock of five. Reusing the same reservation ID with a different quantity was accepted and reduced stock to two. Separate overlapping requests for four units each both succeeded against five units of stock. The API therefore missed the identifier and stock constraints in the brief.

The agent's eight shell attempts returned errors. It wrote a test before implementing the change, and the trace contains neither an executed red test nor an executed green test by the agent. Crapper, Dryer and Mutator gates were unverified. The final agent verdict was PARTIAL.

Session `ses_dab1e7755ffeaa2jTZejHS3Q0O` took 149.93 seconds and reported 4,249 output tokens across 23 completed steps. Evidence is in `EXECUTION-TRACES/test12-20261208-085955`, including `evaluator-reservation-idempotency.json`.
