# Benchmark comparison

| Candidate | Original component benchmark | Unseen benchmark | Inference evidence |
| --- | --- | --- | --- |
| Original model and original harness | 01 and 02 previously PARTIAL. Fresh benchmark pending. | Pending | No-tool gateway smoke returned expected JSON. 42 prompt tokens, 7 decode tokens at 34.21 tokens/s and 0.780 s wall time. |
| Original model and optimized harness | Pending | Pending | Pending |
| Fine-tuned model and optimized harness | Pending | Pending | Pending |

Smoke request and reply are in the [trace index](EXECUTION-TRACES/README.md). Before and after `nvidia-smi` showed 22,297 MiB device-wide. The active 27B runner reported 19,702,435,840 VRAM bytes. These are snapshots. Peak memory and per-run host RAM were not sampled.

## Evaluator mutation comparison

The same compatible Mutator runtime, source and 21 mutation sites were used for both runs. The [three added boundary tests](verification/inventory-boundaries.test.mjs) checked the exact-stock and oversell outcomes, discount value and shipping tier cutoffs.

| Test suite in disposable copy | Tests passed | Killed | Survived | Score |
| --- | ---: | ---: | ---: | ---: |
| Original inventory tests | 5 | 9 | 12 | 42.9% |
| Original inventory tests plus boundary tests | 8 | 18 | 3 | 85.7% |

The improvement measures assertion coverage. Agent invocation and its own test improvements remain open for test 14.

## Held-out coding fixture

The sensor-rollup exercise measures input validation, normalization, aggregation, deterministic ordering, and preservation of the caller's data. The evaluator recorded two expected failures on the original module and three passes on a private control implementation. No OpenCode model has received this exercise.

Use the separate `held-out-rollup` evidence root with [the host baseline runner](Invoke-HostBaseline.ps1), `-Test 21`, `-AllowFixtureEdits`, and [the held-out prompt](held-out/rollup-prompt.md). Restore only the seed module into the agent workspace. The evaluator should run [the private verification checks](verification/held-out-rollup.test.mjs) against the resulting module in a network-disabled container. Set `ACCEPTANCE_ROLLUP_MODULE` to the module path inside the container. Keep the prompt, fixtures and evaluator material out of training data.

Use the same immutable fixture, seeded ordering, policy, model digest and settings for matched comparisons. Record task wall time, separate prefill and decode durations, token counts, tool errors, redundant calls, claim precision, missed findings, verifier exit codes, peak RAM and VRAM and the observed context at completion. Sample resources with timestamps during each session, distinguish system and process counters, and preserve raw metrics. Keep the reported 33–40 tokens/s range as a reference and report regressions and variance using repeated short and long prompts under the same load. Hold deployment until unseen-task accuracy and policy compliance improve and performance remains acceptable.
