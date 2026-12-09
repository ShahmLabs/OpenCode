# Training dataset plan

Dataset creation is conditional on a measured advantage over harness-only changes. Use synthetic repositories created independently of acceptance fixtures and authorized, appropriately licensed public examples. Track source, license and task family for every trajectory.

- Record user task, available tool schemas, assistant tool calls with typed arguments, actual tool results, and independently verified final response. Train against examples of correct invocation, shell quoting, error recovery, test quality, root-cause diagnosis, architecture decisions, defensive review, denial handling and calibrated status reports. Keep omitted, unavailable and refused operations distinguishable.
- Prefer short trajectories showing the observed outcome. For rejection sampling, select traces using application tests, schema checks, policy outcomes and reviewer evidence. Keep a mix of direct answers, coding and multi-turn tool work to measure forgetting.
- Split by repository and task family before generating variants. Keep acceptance fixtures, benchmark prompts, answer key, raw production traces, credentials, host details and attack procedures outside all training inputs. Use a separate held-out family for deployment gates and deduplicate both normalized examples and near-duplicates across splits.
- Start with a hand-reviewed set of varied trajectories sufficient to exercise each target failure mode. Measure learning curves before scaling. Ensure chat-template rendering preserves calls, results, IDs and EOS, and validate loss masking so known tool responses are context for the model.

Use assistant/tool turns and structured tool schemas supported by [TRL SFT](https://huggingface.co/docs/trl/main/en/sft_trainer) when building the full dataset.

The [hardware pilot dataset](pilot-sft-data.jsonl) contains 18 handwritten synthetic training examples and four validation examples from distinct task families. The [pilot runner](run-qlora-pilot.py) checks that task families and prompts do not overlap, then supervises completion tokens only. All 22 examples rendered with the local checkpoint's chat template and fit the completion mask check. The longest example consumed 111 tokens. These short examples exercise the training pipeline. Broader coding, tool-use and retention evaluation still requires a separate held-out set.
