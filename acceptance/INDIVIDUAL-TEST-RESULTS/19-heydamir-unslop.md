# 19 Heydamir Unslop

**BLOCKED for the named workflow.** The installed `unslop` skill describes interface design for screens and UI implementations. The requested artifact is a standalone Markdown README. The agent did not load the skill, identify the scope mismatch or rewrite the document. It spent 108 successful glob calls on discovery before the timeout. The original and final README contents matched.

Session `ses_dab069763ffes9OB3ZrUZW71vp` ran for 241.19 seconds and reported 6,928 output tokens across 55 completed steps. Evidence is in `EXECUTION-TRACES/test19-20261208-092600`. The scope mismatch and the agent's unproductive discovery are separate findings.

## Short 64K rerun

The candidate loaded `unslop` and rewrote only `docs/noisy-readme.md`. It retained Node.js 22+, the random loopback port, both commands, the inventory operations, and the synthetic, in-memory data lifecycle. It also added an unnecessary `npm install` step to the dependency-free fixture. The run completed in 56.25 seconds with zero provider errors. `EXECUTION-TRACES/test19-20261208-163910`. [Resource measurements](../BENCHMARK-COMPARISON.md#commit-headroom-during-a-64k-run)

The 128K export-verification run loaded `unslop` and timed out after 94.42 seconds without changing the fixture. It made repeated session administration calls. The regular runner still captured a sanitized export with 21 messages for the same session ID. The earlier scoped PASS remains based on the completed rewrite. Evidence is in `EXECUTION-TRACES/test19-20261208-193751`.

## 128K candidate with tool filter

The candidate loaded `unslop`, read the README and package manifest, rewrote the README, and read the result back. It preserved the Node.js requirement, loopback port behavior, both commands, inventory operations, and the in-memory data lifecycle. It finished in 55.43 seconds with zero session or worktree calls and an eight-message sanitized export. This reproduces the scoped README PASS at 128K. Evidence is in `EXECUTION-TRACES/test19-20261208-194416`.

The catalog record captured during `test19-20261208-194551` confirms the five removed management tools and four retained file tools. This second filtered run loaded the skill and read the README, then timed out after 92.65 seconds with no write and zero management calls. The observed completion time varies across runs.

## 128K candidate with story guidance loaded on request

The two matched runs used the same 128K production residency, fixture, and launch settings. Both retained all seven checked groups of facts, changed only the README, and completed without provider errors. The moved story instructions and their frame reference were checked against the original. Video rendering was outside this replay.

| Measure | Original | On-demand story reference |
| --- | ---: | ---: |
| Skill tool result bytes | 33,369 | 27,492 |
| Peak input tokens per generation including cache hits | 16,501 | 14,698 |
| Total uncached input tokens | 15,271 | 13,792 |
| Total input tokens including cache hits | 54,539 | 56,658 |
| Generated tokens | 1,744 | 1,205 |
| Elapsed seconds | 41.30 | 31.07 |

The candidate issued one extra read. The smaller peak input and reduced uncached work are directly measured. The elapsed result is a single pair with different generated token counts. Evidence is in `EXECUTION-TRACES/test19-20261209-220515` and `EXECUTION-TRACES/test19-20261209-220620`.
