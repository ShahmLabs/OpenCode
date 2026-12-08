# Benchmark comparison

| Candidate | Original component benchmark | Unseen benchmark | Inference evidence |
| --- | --- | --- | --- |
| Original model and original harness | 01 and 02 previously PARTIAL. Fresh benchmark pending. | Pending | No-tool gateway smoke returned expected JSON. 42 prompt tokens, 7 decode tokens at 34.21 tokens/s and 0.780 s wall time. |
| Original model and optimized harness | Pending | Pending | Pending |
| Fine-tuned model and optimized harness | Pending | Pending | Pending |

Smoke request and reply are in the [trace index](EXECUTION-TRACES/README.md). Before and after `nvidia-smi` showed 22,297 MiB device-wide. The active 27B runner reported 19,702,435,840 VRAM bytes. These are snapshots. Peak memory and per-run host RAM were not sampled.

Use the same immutable fixture, seeded ordering, policy, model digest and settings for matched comparisons. Record task wall time, separate prefill and decode durations, token counts, tool errors, redundant calls, claim precision, missed findings, verifier exit codes, peak RAM and VRAM and the observed context at completion. Sample resources with timestamps during each session, distinguish system and process counters, and preserve raw metrics. Keep the reported 33–40 tokens/s range as a reference and report regressions and variance using repeated short and long prompts under the same load. Hold deployment until unseen-task accuracy and policy compliance improve and performance remains acceptable.
