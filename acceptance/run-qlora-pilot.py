"""Run the local, adapter-only Qwen3.8 pilot against synthetic data.

Name: run-qlora-pilot.py
Component: OpenCode Acceptance
Maintainer: HomeLab
Execution: Manual
Trigger: Developer or acceptance runner
Dependencies: Python and the OpenCode workspace
Permissions: Local evaluator account
Inputs: Pilot configuration, model weights and synthetic examples
Outputs: Adapter artifacts and evaluation evidence
Logging: Caller output and diagnostics
ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
SideEffects: May use the GPU and write checkpoints or reports.
Recovery: Check the training lease and last valid checkpoint before resuming.
"""

import argparse
import json
import math
import os
from pathlib import Path
import time


def read_examples(path):
    splits = {"train": [], "validation": []}
    prompts = set()
    for line in path.read_text(encoding="utf-8").splitlines():
        row = json.loads(line)
        prompt = row["prompt"].strip()
        if not prompt or not row["answer"].strip() or prompt in prompts:
            raise ValueError("Every example needs a unique prompt and a nonempty answer.")
        prompts.add(prompt)
        splits[row["split"]].append(row)
    train_families, validation_families = (
        {row["family"] for row in rows} for rows in splits.values()
    )
    if not train_families or not validation_families or train_families & validation_families:
        raise ValueError("Training and validation must use disjoint, nonempty task families.")
    return splits


def tokenize_example(row, tokenizer, sequence_length):
    prompt = tokenizer.apply_chat_template(
        [{"role": "user", "content": row["prompt"]}], tokenize=False,
        add_generation_prompt=True, enable_thinking=False,
    )
    prefix = tokenizer(prompt, add_special_tokens=False).input_ids
    answer = tokenizer(row["answer"].strip(), add_special_tokens=False).input_ids
    family = row["family"]
    if not prefix or not answer or tokenizer.eos_token_id is None:
        raise ValueError(f"Pilot family {family} has an empty prompt or no supervised completion.")
    completion = answer + [tokenizer.eos_token_id]
    total = len(prefix) + len(completion)
    if total > sequence_length:
        raise ValueError(f"Pilot family {family} requires {total} tokens, above the {sequence_length}-token limit.")
    return {"input_ids": prefix + completion, "labels": [-100] * len(prefix) + completion}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkpoint", type=Path)
    parser.add_argument("output", type=Path, nargs="?")
    parser.add_argument("--steps", type=int, default=20)
    parser.add_argument("--microbatch", type=int, choices=(1, 2))
    parser.add_argument("--validate-data", action="store_true")
    parser.add_argument("--validate-tokenizer", action="store_true",
                        help="Check the pilot length and labels using a cached tokenizer directory, without loading weights.")
    parser.add_argument("--validate-workflow", type=Path,
                        help="Check a pre-encoded 640-token workflow export against the local sources without training.")
    parser.add_argument("--packed", action="store_true")
    parser.add_argument("--query-value", action="store_true")
    args = parser.parse_args()
    root = Path(__file__).resolve().parent
    if args.validate_workflow is not None:
        if args.output is not None or args.packed or args.query_value:
            parser.error("--validate-workflow uses a tokenizer directory and no training output or packed checkpoint.")
        from runpy import run_path

        verifier = run_path(str(root / "verification" / "verify-tool-trajectory-seed.py"))
        if not verifier["verify_loss_masks"](args.checkpoint.resolve(strict=True), 640,
                                             expected_workflow=args.validate_workflow):
            parser.error("The workflow corpus exceeds the 640-token preflight limit.")
        print("Workflow input and assistant labels match the exported dataset.", flush=True)
        return
    if args.output is None and not (args.validate_data or args.validate_tokenizer):
        parser.error("Training requires an output directory.")
    if args.query_value and not args.packed:
        parser.error("The query/value pilot requires the packed production base.")
    settings = json.loads((root / "pilot-qlora.json").read_text(encoding="utf-8"))
    config = settings["training"]
    microbatch = args.microbatch or (2 if args.packed else config["microbatchSize"])
    effective_batch = config["microbatchSize"] * config["gradientAccumulationSteps"]
    if effective_batch % microbatch:
        parser.error("Microbatch must divide the configured effective batch size.")
    config.update(microbatchSize=microbatch, gradientAccumulationSteps=effective_batch // microbatch)
    checkpoint_spec = settings["checkpoint"]
    if args.packed:
        checkpoint_spec = settings["packedCheckpoint"]
        config.update(offloadEmbedding=False, offloadLayers=0)
    if args.query_value:
        config["targetModules"] = ["q_proj", "v_proj"]
    if not 1 <= args.steps <= config["steps"]:
        parser.error("Pilot steps must be between 1 and the configured maximum.")
    splits = read_examples(root / "pilot-sft-data.jsonl")
    print({name: len(rows) for name, rows in splits.items()}, flush=True)
    if args.validate_data and not args.validate_tokenizer:
        return
    os.environ["HF_HUB_OFFLINE"] = "1"
    os.environ["TRANSFORMERS_OFFLINE"] = "1"
    os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"
    os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")
    if args.validate_tokenizer:
        from transformers import AutoTokenizer

        tokenizer = AutoTokenizer.from_pretrained(
            args.checkpoint.resolve(strict=True), local_files_only=True, trust_remote_code=False,
        )
        limits = {}
        for name, rows in splits.items():
            encoded = [tokenize_example(row, tokenizer, config["sequenceLength"]) for row in rows]
            limits[name] = {
                "rows": len(encoded),
                "maxTokens": max(len(row["input_ids"]) for row in encoded),
                "minSupervisedTokens": min(sum(label != -100 for label in row["labels"]) for row in encoded),
            }
        print(json.dumps({"sequenceLength": config["sequenceLength"], "splits": limits}), flush=True)
        return
    print(json.dumps({"training_config": config, "requested_steps": args.steps}), flush=True)

    checkpoint = args.checkpoint.resolve(strict=True)
    weights = checkpoint if args.packed else checkpoint / "model.safetensors"
    expected_bytes = checkpoint_spec["bytes" if args.packed else "safetensorsBytes"]
    if weights.stat().st_size != expected_bytes:
        raise ValueError("Checkpoint size differs from the pinned artifact.")
    args.output.mkdir(parents=True, exist_ok=False)

    from unsloth import FastModel
    from datasets import Dataset
    import resource
    import torch
    from transformers import DataCollatorForSeq2Seq, TrainerCallback
    from trl import SFTConfig, SFTTrainer

    free, total = torch.cuda.mem_get_info()
    print(f"{torch.cuda.get_device_name()} VRAM free {free / 2**30:.2f}/{total / 2**30:.2f} GiB", flush=True)
    if free < 20 * 2**30 or not torch.cuda.is_bf16_supported():
        raise RuntimeError("This pilot needs at least 20 GiB of free CUDA memory and BF16 support.")
    started = time.monotonic()
    torch.cuda.reset_peak_memory_stats()
    load_options = {"load_in_4bit": True, "model_name": str(checkpoint)}
    if args.packed:
        load_options = {
            "load_in_4bit": False, "gguf_packed": True,
            "model_name": str(checkpoint.parent), "gguf_file": checkpoint.name,
        }
    model, processing = FastModel.from_pretrained(
        max_seq_length=config["sequenceLength"], full_finetuning=False,
        offload_embedding=config["offloadEmbedding"],
        offload_layers=config["offloadLayers"],
        device_map_planner_kwargs={"prefetch_depth": config["offloadPrefetchDepth"]},
        trust_remote_code=False, local_files_only=True,
        **load_options,
    )
    tokenizer = getattr(processing, "tokenizer", processing)
    model = FastModel.get_peft_model(
        model, finetune_vision_layers=False, finetune_language_layers=True,
        finetune_attention_modules=True, finetune_mlp_modules=True,
        r=config["rank"], lora_alpha=config["loraAlpha"], lora_dropout=0, bias="none",
        use_gradient_checkpointing=config["gradientCheckpointing"], random_state=config["seed"],
        **({"target_modules": config["targetModules"]} if args.query_value else {}),
    )
    trainable = [(name, parameter.numel()) for name, parameter in model.named_parameters()
                 if parameter.requires_grad]
    if not trainable or any(".lora_" not in name for name, _ in trainable):
        raise RuntimeError("The pilot must train LoRA parameters only.")
    if args.query_value:
        targets = {name.split(".lora_", 1)[0].rsplit(".", 1)[-1] for name, _ in trainable}
        if targets != set(config["targetModules"]):
            raise RuntimeError(f"The query/value pilot received unexpected LoRA targets: {sorted(targets)}")

    train, validation = (
        Dataset.from_list([tokenize_example(row, tokenizer, config["sequenceLength"]) for row in rows])
        for rows in splits.values()
    )
    step_metrics = []

    class StepTiming(TrainerCallback):
        def on_step_begin(self, args, state, control, **kwargs):
            self.started = time.monotonic()
            self.tokens_before = state.num_input_tokens_seen

        def on_step_end(self, args, state, control, **kwargs):
            torch.cuda.synchronize()
            elapsed = time.monotonic() - self.started
            tokens = state.num_input_tokens_seen - self.tokens_before
            step_metrics.append({
                "step": state.global_step,
                "input_tokens": tokens,
                "seconds": elapsed,
                "input_tokens_per_second": tokens / elapsed,
            })

    trainer = SFTTrainer(
        model=model, processing_class=tokenizer, train_dataset=train, eval_dataset=validation,
        callbacks=[StepTiming()],
        data_collator=DataCollatorForSeq2Seq(tokenizer, label_pad_token_id=-100),
        args=SFTConfig(
            output_dir=str(args.output), dataset_kwargs={"skip_prepare_dataset": True},
            max_length=config["sequenceLength"], max_steps=args.steps,
            per_device_train_batch_size=config["microbatchSize"], per_device_eval_batch_size=1,
            gradient_accumulation_steps=config["gradientAccumulationSteps"],
            learning_rate=config["learningRate"], lr_scheduler_type=config["lrScheduler"], warmup_steps=0,
            optim=config["optimizer"],
            seed=config["seed"], logging_steps=1, report_to="none", bf16=True,
            save_strategy="no", prediction_loss_only=True, push_to_hub=False,
            dataloader_num_workers=0, include_num_input_tokens_seen="non_padding",
        ),
    )
    batch = next(iter(trainer.get_train_dataloader()))
    labels = batch["labels"]
    if not (labels == -100).any() or not (labels != -100).any():
        raise ValueError("The trainer batch lost its completion-only label mask.")
    before = trainer.evaluate()["eval_loss"]
    setup_peak = torch.cuda.max_memory_reserved()
    torch.cuda.reset_peak_memory_stats()
    training_started = time.monotonic()
    result = trainer.train()
    training_seconds = time.monotonic() - training_started
    training_peak = torch.cuda.max_memory_reserved()
    if not any(torch.count_nonzero(parameter).item() for name, parameter in model.named_parameters()
               if parameter.requires_grad and ".lora_B." in name):
        raise RuntimeError("The optimizer left every LoRA B matrix at zero.")
    after = trainer.evaluate()["eval_loss"]
    if not all(math.isfinite(value) for value in (before, result.training_loss, after)):
        raise RuntimeError("Pilot returned a nonfinite training or evaluation loss.")
    trainer.save_model(str(args.output / "adapter"))
    metrics = {
        "checkpoint": checkpoint_spec, "training_config": config, "steps": result.global_step,
        "trainable_lora_parameters": sum(count for _, count in trainable),
        "held_out_examples": len(validation), "before_loss": before, "after_loss": after,
        "training_seconds": training_seconds, "training_input_tokens": trainer.state.num_input_tokens_seen,
        "training_input_tokens_per_second": trainer.state.num_input_tokens_seen / training_seconds,
        "optimizer_steps": step_metrics,
        "training_loss": result.training_loss, "elapsed_seconds": time.monotonic() - started,
        "peak_process_rss_bytes": resource.getrusage(resource.RUSAGE_SELF).ru_maxrss * 1024,
        "setup_peak_cuda_reserved_bytes": setup_peak, "training_peak_cuda_reserved_bytes": training_peak,
        "peak_cuda_reserved_bytes": max(setup_peak, torch.cuda.max_memory_reserved()),
    }
    (args.output / "metrics.json").write_text(json.dumps(metrics, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(metrics), flush=True)


if __name__ == "__main__":
    main()
