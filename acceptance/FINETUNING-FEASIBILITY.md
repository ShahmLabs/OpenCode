# Fine-tuning feasibility

**Start with the harness.** The public inference artifact matches the active runner's hash. The publisher links a Transformers source repository for the release. Exact tensor lineage for the TBrill variant remains unverified. A public Qwen3.8-27B QLoRA pilot is documented for 24 GB, but the pilot would represent a separate baseline unless its checkpoint lineage matches the active runner.

## Architecture, tokenizer and weights

The running service identifies the active artifact as `qwen35`, 27.3B, IQ4_XS. The installed tag under the same alias reports a different digest and identifies a Huihui model. A plausible DavidAU Cold Fusion release supplies Apache-2.0 Transformers weights in 12 safetensors shards, tokenizer files, an index and a separate restored MTP tensor file. Its public model card points to Qwen/Qwen3.8-27B, also Apache-2.0. The upstream Transformers architecture is in the `qwen3_5` family. The model's published GGUF revision is pinned in the baseline report. The linked Transformers source has 55,458,149,512 bytes across 12 main shards at revision `079b2b268c637b77f2fb4ab6a5ca1edc47d462a5`. Before claiming candidate equivalence, verify exact tensor lineage for the TBrill variant, template, tokenizer special tokens and effective reasoning parameters. [DavidAU source files](https://huggingface.co/DavidAU/Qwen3.8-27B-TURBO-Fable-Cold-Fusion-735-882-Heretic-Uncensored-NM-DAU/tree/main), [Qwen model card](https://huggingface.co/Qwen/Qwen3.8-27B).

Train from original or verified merged Transformers-format weights. Treat the current GGUF as the preserved inference artifact. A compatible adapter can be merged into the pinned base and exported with a compatible GGUF converter. Unsloth documents Q4_K_M export for Qwen3.8. Verify the target IQ4_XS conversion and MTP behavior separately, and measure tool call parsing, chat template fidelity, context and performance after export. [Unsloth Qwen3.8 guide](https://unsloth.ai/docs/models/qwen3.8/train), [TRL and PEFT integration](https://huggingface.co/docs/trl/en/peft_integration).

## Methods

| Method | Role |
| --- | --- |
| BF16 LoRA | Strong comparison if sufficient hardware is available. The guide places Qwen3.8 LoRA above 36 GB, beyond the installed card. |
| QLoRA with SFT | First pilot once weights and hardware are confirmed. Supervise reliable tool calls, verified edits and accurate conclusions. |
| Tool-calling trajectories | Use structured tool schemas and assistant/tool turns, fit the serving template, and verify actual output effects. |
| Rejection sampling | Retain verified trajectories and short, correct recoveries for SFT. |
| DPO | Compare later with labeled preference pairs containing materially different outcomes, after establishing SFT benefit. |
| Knowledge distillation | Consider compact, verified teacher demonstrations from authorized data. Score with independent tests. |
| Synthetic data and curriculum | Use small independent repositories and increase task and context complexity only after simpler skills transfer. |
| Model merging | Use the matched base for adapter export. Unrelated merges complicate attribution and may change tool calling or styles. |
| Quantization-aware training | Defer. Compare deployment quants of the same checkpoint first so accuracy differences can be measured. |
| Reinforcement learning | Consider only after SFT with deterministic test or schema rewards. Rollout cost and reward validity dominate a small pilot. |

## Framework and resource gates

- **Unsloth** gives a concrete dense Qwen3.8-27B path using its prequantized 4-bit model, Flash Linear Attention, embedding offload and gradient checkpointing. Confirm actual kernel and driver compatibility on the target WSL/PyTorch stack and validate the exact candidate.
- **TRL and PEFT** provide SFT, DPO and adapter handling. Use a compatible Transformers version and verify label masking and text/tool rendering in a one-batch test. Library support alone leaves peak memory and kernel behavior open. [TRL SFT](https://huggingface.co/docs/trl/main/en/sft_trainer), [TRL CLI](https://huggingface.co/docs/trl/main/clis).
- **Axolotl** documents activation offload and a Qwen3.5 27B QLoRA/FSDP example. Verify the exact dense Qwen3.8 checkpoint on one card. The Flash Next recipe describes a different model. [Axolotl activation checkpointing](https://docs.axolotl.ai/docs/activation_checkpointing.html), [Axolotl QLoRA/FSDP](https://docs.axolotl.ai/docs/fsdp_qlora.html).

The host has 24 GiB VRAM, approximately 31.5 GiB RAM and approximately 171 GiB free on C: at observation. One sample showed about 8.2 GiB host RAM available, and the loaded service used about 21.8 GiB device-wide. A pilot needs a separate machine or an explicitly scheduled GPU maintenance window. No coexistence fit is established. BF16 weight storage alone is roughly 55 GB decimal at 27.3B parameters. Source weights, merged weights, a quantized export, caches and runtime can consume much of the free volume. Measure before downloading. CPU embedding or activation offload trades memory for RAM and bandwidth, and full checkpoint merging in the host's current available RAM is unproven.

The end-of-evaluation check found an RTX 3090 with compute capability 8.6, driver 621.40 and 24,576 MiB of VRAM. C: had 164.4 GiB free and D: had 124.3 GiB. Kali WSL exposed `/dev/dxg`, which confirms the guest GPU device is available to probe. Its Python environment did not have PyTorch, Unsloth, TRL, PEFT, or Axolotl installed. The local CUDA kernel, optimizer and peak-memory checks remain pending an isolated pilot setup.

After approval, use the pinned framework and model revision. Start at 1,024 tokens, microbatch 1, gradient accumulation 4, rank 16, alpha 16, 8-bit AdamW and gradient checkpointing. Test 2,048 tokens only after measuring headroom. Profile 20 steps for wall time, effective tokens, GPU peaks, host RSS, disk growth and errors. Estimate duration as startup and export overhead plus measured median seconds per optimizer step times planned steps. No training duration or quality improvement was measured. Budget training, source-weight downloads and export separately from inference. [Unsloth SFT recipe](https://unsloth.ai/docs/models/qwen3.8/train).

The [pilot settings](pilot-qlora.json) pin a separate public NF4 control. Its published weights total 22,344,833,801 bytes before cache and runtime overhead. The current host experienced AWAC memory pressure during inference alone. Use a maintenance window or a separate GPU before downloading and training. Compare the control against its own untuned checkpoint first. A successful run would establish hardware feasibility, while transfer to the deployed TBrill model would require verified matching source weights and separate evaluation. [Pinned public control](https://huggingface.co/unsloth/Qwen3.8-27B-unsloth-bnb-4bit/tree/8aa5f05d26b7205477066e1449e0af13f762a299).
