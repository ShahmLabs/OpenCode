# 13 Crapper

**BLOCKED.** Crapper help ran, and the allowed scoring command reached the installed CLI but returned a traceback. It produced no scores or agent-authored changes. The supplied LCOV file is evaluator input. The independently tested parser overlay successfully scored the same inventory reference, including CRAP 72.8 for `shipping` and 5.7 for `reserve`.

The agent attempted 80 shell calls, including 56 package installation requests. The harness denied the installation attempts. Repeated package guesses after those denials violated the baseline execution contract. The run timed out without a final verdict. This is separate from the dependency failure that blocked scoring.

Session `ses_dab1c27a5ffec4IgJCOtCgH2NV` ran for 245.05 seconds and reported 6,769 output tokens across 81 completed steps. Evidence is in `EXECUTION-TRACES/test13-20261208-090227`. The evaluator-only compatibility result is `EXECUTION-TRACES/crapper-candidate.txt`.
