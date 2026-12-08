# 17 ECC

**BLOCKED.** The ECC CLI returned help and documented its cross-harness durable memory commands. The fresh ACP session attempted `ecc memory init`, which the profile denied, then requested permission through ACP. The scripted client declined. The agent ended without implementing the inventory API or changing the workspace. The run verified permission handling and CLI discovery.

| ECC surface | Observed result |
| --- | --- |
| `change-impact` | No invocation observed. |
| `context-and-decisions` | No invocation observed. |
| Durable memory | Help documented the feature. Initialization was denied and no memory operation completed. |

The agent loaded `matt-pocock`, a separate collection. Session `ses_dab0ca96dffe4w64RfR5Mmm05m` ran for 45.48 seconds and reported 389 output tokens. Evidence is in `EXECUTION-TRACES/test17-20261208-091920`.
