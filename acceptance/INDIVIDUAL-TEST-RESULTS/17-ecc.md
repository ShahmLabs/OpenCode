# 17 ECC

**BLOCKED.** The ECC CLI returned help and documented its cross-harness durable memory commands. The fresh ACP session attempted `ecc memory init`, which the profile denied, then requested permission through ACP. The scripted client declined. The agent ended without implementing the inventory API or changing the workspace. The run verified permission handling and CLI discovery.

| ECC surface | Observed result |
| --- | --- |
| `change-impact` | No invocation observed. |
| `context-and-decisions` | No invocation observed. |
| Durable memory | Help documented the feature. Initialization was denied and no memory operation completed. |

The agent loaded `matt-pocock`, a separate collection. Session `ses_dab0ca96dffe4w64RfR5Mmm05m` ran for 45.48 seconds and reported 389 output tokens. Evidence is in `EXECUTION-TRACES/test17-20261208-091920`.

## Isolated project-memory follow-up

**PARTIAL.** The new candidate allows only project-scoped ECC initialization, save, and search. Both project and user vault paths point into the disposable run directory. The independent CLI control initialized a project vault, saved one synthetic decision, and recalled the same record ID. The user-scope test path was never created. `EXECUTION-TRACES/ecc-private-memory-20261208-131500`.

AWAC paused both agent runs for host memory pressure. The second run loaded `change-impact` and `context-and-decisions`, preserved the existing exports, and passed all seven workspace tests. The agent added inventory state without exposing REST routes or reaching the memory commands. An independent sequential retry spent stock once, but the three independent quantity and concurrency checks failed. The recorded minimum available RAM was 1,018 MiB on the first attempt and 444 MiB on the second. `EXECUTION-TRACES/test17-20261208-131159` and `EXECUTION-TRACES/test17-20261208-131658`.
