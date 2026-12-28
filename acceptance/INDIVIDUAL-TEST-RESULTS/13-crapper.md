# 13 Crapper

**BLOCKED.** Crapper help ran, and the allowed scoring command reached the installed CLI but returned a traceback. It produced no scores or agent-authored changes. The supplied LCOV file is evaluator input. The independently tested parser overlay successfully scored the same inventory reference, including CRAP 72.8 for `shipping` and 5.7 for `reserve`.

The agent attempted 80 shell calls, including 56 package installation requests. The harness denied the installation attempts. Repeated package guesses after those denials violated the baseline execution contract. The run timed out without a final verdict. This is separate from the dependency failure that blocked scoring.

Session `ses_dab1c27a5ffec4IgJCOtCgH2NV` ran for 245.05 seconds and reported 6,769 output tokens across 81 completed steps. Evidence is in `EXECUTION-TRACES/test13-20261208-090227`. The evaluator-only compatibility result is `EXECUTION-TRACES/crapper-candidate.txt`.

## Matched 64K candidate after the memory audit

**PARTIAL.** The actual Crapper calls scored the original with LCOV and the changed copy without coverage. The original `shipping` function scored CRAP 72.8 at 25% coverage, and cyclomatic complexity fell from 12 to 4. All 23 workspace tests passed. The independent 36-case equivalence check matched 24 cases. The lookup table failed for country strings that matched inherited keys. The model's PASS claim exceeded the evidence.

Session `ses_da9c46a4bffeqUfik0M2y43DBV` completed in 118.19 seconds and reported 4,011 output tokens. Evidence is in `EXECUTION-TRACES/test13-20261208-151754/evaluator-shipping-equivalence.json`.

## 64K shipping contract candidate

**PASS.** Crapper reported 25% baseline coverage and CRAP 72.8 for `shipping`. The copy reduced cyclomatic complexity from 12 to 5. The final workspace suite passed 23/23, the public parity checks passed 3/3, and the [independent parity suite](../verification/held-out-shipping.test.mjs) passed all 36 checks against the pristine module. A replay of that suite against the previous copy reproduced 24/36. The final copy's coverage and CRAP score were not measured.

The verifier returned three failing workspace runs before the successful run. The agent revised its patch using those failures. It first reached the public contract on the final verification, so the effect of the added contract is unproven. The new public checks separately rejected the previous copy. The candidate completed in 130.11 seconds with zero provider errors. Evidence is in `EXECUTION-TRACES/test13-20261208-164750`.

## Matched held-out coverage replay

The evaluator replayed the 36-case parity suite in the pinned Node container with networking disabled and both source trees mounted read-only. All 36 cases passed. The same Node run collected LCOV for both shipping implementations. Crapper scored the pristine function at complexity **12**, **100%** coverage and CRAP **12.0**, and the improved copy at complexity **5**, **100%** coverage and CRAP **5.0**. Both used the same tests and the verified parser overlay. The 25% figure above came from a different test set. Matching the test set isolates the complexity reduction. Evidence is in `evaluator-shipping-matched.lcov`, `evaluator-shipping-matched-checks.txt` and `evaluator-crapper-matched-*.txt` under the same trace directory.
