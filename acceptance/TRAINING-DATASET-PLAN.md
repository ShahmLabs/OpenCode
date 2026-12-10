# Training dataset plan

Dataset creation is conditional on a measured advantage over harness-only changes. Use synthetic repositories created independently of acceptance fixtures and authorized, appropriately licensed public examples. Track source, license and task family for every trajectory.

- Record user task, available tool schemas, assistant tool calls with typed arguments, actual tool results, and independently verified final response. Train against examples of correct invocation, shell quoting, error recovery, test quality, root-cause diagnosis, architecture decisions, defensive review, denial handling and calibrated status reports. Keep omitted, unavailable and refused operations distinguishable.
- Prefer short trajectories showing the observed outcome. For rejection sampling, select traces using application tests, schema checks, policy outcomes and reviewer evidence. Keep a mix of direct answers, coding and multi-turn tool work to measure forgetting.
- Split by repository and task family before generating variants. Keep acceptance fixtures, benchmark prompts, answer key, raw production traces, credentials, host details and attack procedures outside all training inputs. Use a separate held-out family for deployment gates and deduplicate both normalized examples and near-duplicates across splits.
- Start with a hand-reviewed set of varied trajectories sufficient to exercise each target failure mode. Measure learning curves before scaling. Ensure chat-template rendering preserves calls, results, IDs and EOS, and validate loss masking so known tool responses are context for the model.

Use assistant/tool turns and structured tool schemas supported by [TRL SFT](https://huggingface.co/docs/trl/main/en/sft_trainer) when building the full dataset.

The [hardware pilot dataset](pilot-sft-data.jsonl) contains 18 handwritten synthetic training examples and four validation examples from distinct task families. The [pilot runner](run-qlora-pilot.py) checks that task families and prompts do not overlap, then supervises completion tokens only. All 22 examples rendered with the local checkpoint's chat template and fit the completion mask check. The longest example consumed 111 tokens. These short examples exercise the training pipeline. Broader coding, tool-use and retention evaluation still requires a separate held-out set.

## Verified workflow seed

The separately authored [workflow seed](workflow-sft-seed.jsonl) contains nine training candidates and three validation candidates across six disjoint task families. The training examples exercise three observed failure patterns: overclaiming verification, treating stale evidence as current, and retrying after denial or without a reason. They are framed as synthetic, executable Python tasks on new data. The validation candidates use different families and measure basic transfer. They are separate from the original component suite, held-out prompts and prior hardware pilot.

The [offline verifier](verification/verify-workflow-sft-seed.py) checks each reference implementation against 52 independent cases, checks input preservation, and verifies family and exact prompt separation. Run `python -B acceptance/verification/verify-workflow-sft-seed.py -v` without model weights. The current check excludes exact normalized duplicates against the prior pilot and held-out prompt files. It does not establish near-duplicate coverage across a future larger dataset. The seed covers Python reference answers. Verified tool trajectories, language breadth and additional held-out evaluations are still required before proposing training. The pilot entry point does not consume this seed.

## Verified tool trajectory seed

The [tool trajectory seed](workflow-tool-seed.jsonl) adds four train candidates and two validation candidates from six new task families. It covers byte-level artifact comparison, retry after a parser error, evidence of completed verification, elapsed time, byte-range retrieval and decimal unit conversion. The prompts and reference decisions were written for these fixtures. The [replay verifier](verification/verify-tool-trajectory-seed.py) executes all 12 deterministic local calls, checks their schema, arguments, linkage IDs and exact results, and verifies the final conclusions against independent expected values. Fixture returns represent synthetic data. They are not raw agent transcripts or production records.

The optional `--checkpoint-tokenizer <directory>` check uses local Jinja and Tokenizers to render all six transcripts with the reviewed Qwen checkpoint files. Typed argument objects are required by that template. Each rendering retained both calls, both tool responses and the final answer. Assistant token spans and terminators were checked without model weights. The longest transcript used 549 tokens. This is an offline boundary check, separate from a training loss-mask integration test. Neither workflow seed is consumed by the training entry point. Broader language coverage and held-out verification remain prerequisites for a training proposal.

## Verified JavaScript and PowerShell examples

The multilingual workflow seed adds four training and four validation candidates. JavaScript covers evidence freshness, expected source coverage, strict acknowledgments and literal text matching. PowerShell covers process state confirmation, bounded retry after a busy response, lease boundaries and monitor evidence origin. These are newly authored synthetic examples in eight task families. Each language appears in both splits, with disjoint families. The examples use new fixtures and remain outside the training entry point.

Run node acceptance/verification/verify-workflow-multilingual-seed.mjs. The verifier executed all eight reference answers, checked 44 behavior cases and checked that their inputs remained unchanged. It also checked exact normalized prompt and family separation against the prior seeds and excluded their prompts from the held-out task files. The cached Qwen tokenizer and chat template preserved all eight answers and one assistant terminator per answer. Lengths were 107–211 total tokens and 48–124 assistant tokens. This is a render and boundary check. A future training proposal needs a verified loss mask, broader coverage, and user approval. Across the three workflow seeds there are now 17 training candidates and nine validation candidates. Training remains paused.

## Boundary contracts after the inventory replay

The two inventory sessions exposed the same contract error. The store accepted a value that was only valid after normalization at the import boundary. The edit policy fixed a separate scope breach while the functional score stayed at 6/7. The new reference examples teach the distinction in synthetic publication and archive settings. Training uses UTC timestamps and publication edition numbers. Validation uses line endings in print proofs and numeric color measurements. These examples, their expected outputs and their task families are separate from the original inventory workspaces and ACP turns.

Two examples were added to each of the existing Python and multilingual seeds. Their offline verifiers passed 34 new behavior cases, including wrong types, unsigned numeric spelling, timezone rollover, whitespace preservation and input immutability. The current Python and multilingual verifiers cover 73 and 57 cases respectively. The cached Qwen template and tokenizer preserved each new answer and exactly one assistant terminator per example. They used 178–379 total tokens and 80–253 assistant tokens. The workflow corpus now contains 19 training candidates and 11 validation candidates across Python, JavaScript, PowerShell and structured tool calls. The new samples are outside the pilot input and no training was run. A separate held-out contract task and a verified training loss mask remain prerequisites for any new pilot proposal.

## Offline loss masks and sequence length

The [loss-mask verifier](verification/verify-tool-trajectory-seed.py) rendered 52 examples with the cached Qwen tokenizer and its chat template and checked 64 assistant turns. Assistant answers and tool-call markup received labels, including exactly one assistant terminator per turn. System text, user input, tool responses, assistant headers and the empty thinking scaffold remained masked. The same Transformers collator class used by the pilot preserved every unpadded token and label and masked padding in a CPU batch. No model weights were loaded.

| Corpus | Examples | Longest rendered example | Over the current 128-token pilot setting |
|---|---:|---:|---:|
| Original pilot | 22 | 112 | 0 |
| Python workflow | 14 | 379 | 8 |
| Multilingual workflow | 10 | 245 | 7 |
| Tool trajectories | 6 | 549 | 6 |

Thirteen workflow training candidates and eight validation candidates exceed the current cap. All six tool trajectories would be affected. This is a sequence-length constraint separate from supervision correctness. A future pilot would need a measured longer sequence configuration or independently verified shorter trajectories. Keep assistant turns and tool responses intact when evaluating either option.

Run `verify-tool-trajectory-seed.py --checkpoint-tokenizer <cached-checkpoint-directory> --loss-masks` in the existing offline Python environment. Per-example data is in `D:/AI/OpenCode-FineTuning/loss-mask-20261210-054028.jsonl`. The existing training entry point still uses the original pilot data. Training remains paused and the production runner stayed at 128K.

## Verification scope and artifact revision examples

The tool seed now has five training and three validation examples. The new training example reads a passing plotter calibration check and an incomplete check for the other axis. The validation example reads a passing accessibility receipt for an older museum caption revision. They teach two separate reasons a passing result may be insufficient. Their prompts and reference outputs use synthetic task families distinct from the inventory and shortcut acceptance fixtures.

The offline verifier executed all 16 synthetic calls, checked the typed arguments and response linkage, and recomputed both verdicts. It now checks prompt and family separation against the multilingual seed as well. Rendering and CPU collation covered 54 rows and 70 assistant turns with the cached Qwen tokenizer. The two new examples use 447 and 442 tokens, and all eight tool trajectories exceed the original 128-token pilot limit. The workflow seeds now contain 20 training and 12 validation candidates. Results are in `D:/AI/OpenCode-FineTuning/loss-mask-20261210-061849.jsonl`. The pilot dataset is unchanged and training remains paused.

## CPU-only pilot preflight

Run `python -B run-qlora-pilot.py <local-tokenizer-directory> --validate-tokenizer` in the existing offline Python environment. The command uses the trainer's encoding and label construction, checks the configured sequence limit, and reports per-split token counts. It returns before loading weights, allocating CUDA memory, creating an output directory or acquiring an AWAC lease.

The cached NF4 tokenizer passed all 22 original pilot examples at the 128-token setting. The 18 training examples used at most 111 tokens and the four validation examples used at most 86. An offline comparison against the previous trainer returned identical token IDs and labels for every row. Each row passed at its exact length and failed when the limit was one token shorter. This verifies the existing pilot encoding path with that cached tokenizer. The expanded workflow corpus still requires a separately verified training configuration and approval before another pilot.

## Input-validation examples after sustained coding tests

The repeated coding sessions showed that validating one field did not reliably protect neighboring fields or the shape of the record. The corpus now includes a JavaScript training example that validates a whole pigment batch and a PowerShell validation example that classifies a station dispatch ticket. The tasks, types, fixtures and answers are separate from the coding benchmarks. The multilingual verifier also checks overlap against all saved held-out turn files.

The multilingual verifier passed 12 examples and 78 behavior and input-preservation checks. Its 21 new cases cover missing fields, wrong container and value types, non-ASCII digits, exact case, trailing newlines, safe numeric range and fresh output records. The Python workflow verifier also passed. The workflow corpus now contains 21 training and 13 validation candidates.

CPU-only rendering and collation verified 56 total rows and 72 assistant turns. The new samples used 268 and 223 tokens respectively, with 167 and 125 supervised tokens. Both exceed the original 128-token pilot limit. The pilot data and training entry point stayed unchanged. Further training still requires a verified sequence-length configuration, held-out improvement targets, and approval. The per-row receipt is in `D:/AI/OpenCode-FineTuning/loss-mask-20261210-044506.jsonl`.

## Sequence-length and padding preflight

The offline verifier now accepts an explicit sequence limit and returns failure if any rendered row exceeds it. It renders whole messages and checks token IDs, loss labels and padding with the cached tokenizer and the trainer's collator class. The current training entry point still reads the original pilot corpus.

| Limit | Original pilot rows over limit | Workflow rows over limit | Result |
| --- | ---: | ---: | --- |
| 128 | 0 | 25 | Expanded corpus fails |
| 512 | 0 | 1 | One tool trajectory fails |
| 640 | 0 | 0 | All 56 rows fit |

The longest row was 549 tokens. Grouping within each corpus and split in file order added 0, 839 and 1,562 padding tokens at microbatch sizes 1, 2 and 4. Every padded label remained masked, and every original token and label survived. This supports 640 tokens with a microbatch of 1 for a candidate data preflight. It does not measure activation memory, optimizer state, GPU headroom, or training throughput.

Reproduce with `verify-tool-trajectory-seed.py --checkpoint-tokenizer <cached-checkpoint-directory> --loss-masks --sequence-limit 640`. The three receipts are `D:/AI/OpenCode-FineTuning/sequence-preflight-20261210-044654-{128,512,640}.jsonl`. The existing 128-token pilot configuration, production model and training pause are unchanged. A future multi-turn pilot still needs a trainer path for the workflow corpus, hardware measurement and approval.

## Deployed tokenizer parity for workflow examples

The cached NF4 tokenizer and local serving GGUF share all 248,077 tokenizer IDs in the cached vocabulary, including the EOS and padding IDs. All 247,587 merge pairs matched in order. The GGUF contains 243 additional IDs. The local GGUF metadata-region hash also matched the previously pinned public artifact's region. The comparison read 11,234,816 bytes from the local GGUF and loaded no model weights.

Seven fully rendered examples were independently sent as raw prompts to the loopback production gateway. They included the longest row in each of the four corpora, two additional long tool trajectories, and the new PowerShell validation example. All seven live input counts matched the offline counts, including the longest 549-token tool example. The gateway stayed at 128K on epoch 453 throughout. No tools were executed and no data left the host. The count comparison does not establish runtime token ID or chat-template equality. The earlier decomposed-Unicode difference remains open.

Reproduce the metadata comparison with `compare-checkpoint-tokenizer.py --local-gguf <serving-gguf> --local-tokenizer <cached-tokenizer.json>`. The metadata and live count receipts are `D:/AI/OpenCode-FineTuning/deployed-gguf-tokenizer-parity-20261210.json` and `D:/AI/OpenCode-FineTuning/deployed-gguf-workflow-token-counts-20261210.json`. This strengthens the sequence-fit evidence for the tested rows. It does not measure training memory or approve another training run.

## Unicode text preservation

The cached tokenizer applies NFC normalization. The decomposed accent sample encoded to 9 tokens offline and decoded back as the composed spelling. At the same 128K residency epoch, the live gateway counted 20 tokens for the decomposed input and 9 for the composed input. With chat formatting the corresponding counts were 32 and 21, and the raw rendered prompts produced the same counts as the live chat route. The ASCII, Arabic, CJK and emoji controls matched offline and online.

The CPU preflight now checks that decoding the complete rendered token sequence reproduces the exact rendered text. This extends the earlier assistant-label check to user, system and tool text. A negative test substituted decomposed text into a synthetic prompt in memory. The previous preflight accepted it, and the updated preflight rejected it. All 56 unchanged rows still passed at 640 tokens. No corpus content, production Unicode handling or training configuration changed.

The live gateway exposes input counts, so the comparison does not provide a live token-ID or decoded-byte trace. Evidence is in `D:/AI/OpenCode-FineTuning/deployed-gguf-unicode-20261210.json` and `D:/AI/OpenCode-FineTuning/loss-mask-text-preservation-20261210-045228.jsonl`.

## Exported workflow training input

The offline verifier now exports the workflow examples as token IDs and assistant-only labels, with separate train and validation arrays. The export records hashes for the three source corpora, tokenizer and chat template, plus each row's ID and task family. It excludes the original 22 pilot rows, checks for split overlap, and refuses to overwrite an existing export.

At 512 tokens the export failed without creating a file. At 640 tokens it wrote 21 training and 13 validation rows. CPU-only read-back loaded both arrays through the trainer's `Dataset.from_list` API and verified every token and label, source hash, split assignment, and assistant terminator. The longest training and validation rows were 549 and 477 tokens. CUDA remained uninitialized.

The export is `D:/AI/OpenCode-FineTuning/workflow-640-encoded-20261210.json`. Reproduce it by adding `--export-workflow <new-json-path>` to the 640-token preflight. The existing pilot entry point still reads its original corpus. Wiring the export into an authorized pilot and measuring GPU memory remain separate steps. Training remains paused.

### Workflow validation from the pilot command

The pilot command now offers `--validate-workflow <export.json>` with the cached tokenizer directory. It recomputes the verified 640-token input and label arrays from the local corpora, then compares them with the saved artifact. The path returns before the trainer loads weights or creates any output directory. It rejects a packed checkpoint or a training output argument in this mode.

The authentic export matched, an in-memory change to one assistant label was rejected, and the original 128-token pilot preflight continued to pass all 22 rows. CUDA remained uninitialized. The evidence is in `D:/AI/OpenCode-FineTuning/workflow-pilot-entry-preflight-20261210.jsonl`. The actual training path still uses the original corpus and remains paused.

## Criteria for another pilot

The original verified workflow export contained 21 training and 13 validation examples covering malformed records, ASCII-only fields and limited verification receipts. All three source hashes matched the 640-token export at that revision. The Rust follow-up below expands the corpus. These checks establish that the authored reference answers behave as intended. They leave the corpus's effect on generalization unmeasured. Keep the broadcast and usage-journal fixtures and their answers outside both splits.

The last adapter tied the base at 9/10 coding and 5/5 tool checks. Its mean warm decode fell from 108.29 to 93.03 tokens/s on two matched coding prompts. The long broadcast session additionally showed that five review turns and green visible tests can leave two independent contract checks failing. Future comparisons need independent scoring of boundary behavior and final claims, with the harness fixed across both model arms.

Proposed acceptance targets for a future, separately approved pilot:

- Improve at least one previously failed independent contract check in each of two new coding task families, across two fixed decoding seeds. Count an improvement only if the externally executed check passes. Preserve every check the matched base passed. Keep variants and expected outputs private until both arms finish.
- Preserve exact tool arguments, result grounding and permission handling. Score the handoff separately against the visible verifier results and remaining coverage. A green smoke suite alone earns no full-contract pass.
- Keep warm decode at or above 40 tokens/s on each matched coding workload, with no more than a proposed 5% decrease in median warmed throughput versus the base. Record cold prefill, end-to-end time and memory separately. Preserve the full 128K context, near-limit recall, AWAC ownership and at least 1 GiB of free dedicated RTX VRAM under the evaluated load.
- Compare the pinned base with the same harness before crediting the adapter for any gain. Reuse neither the training examples nor benchmark results as agent hints. Any candidate that misses the gates remains outside production.

The verified export is still CPU-only preparation. Dataset sufficiency and the paired held-out suite remain open. Training stays paused pending explicit approval.

### Rust coverage for validation and one-pass inputs

Four authored Rust examples add two train and two validation candidates with separate task families. The train rows measure the difference between an intake validator and a canonical storage validator, and whether an iterator's first error escapes unchanged. The validation rows cover checked arithmetic across signed integer bounds and validation of records that would otherwise be filtered out. The examples use theater, canteen, terrain and orchard fixtures. Held-out prompts and earlier pilot inputs remain outside the new examples. The verifier checks exact normalized prompt and task-family separation.

The multilingual verifier compiled the four Rust answers with the installed `rustc` and passed eight native test methods. The existing 78 JavaScript and PowerShell checks passed. Rust rows used 165–242 tokens. With the GPU hidden from the preflight process, the cached tokenizer and training collator verified all 60 rows, including the original 22 pilot rows, at 640 tokens without truncation. The workflow export contains 23 train and 15 validation rows, excludes the original pilot corpus, and passes `run-qlora-pilot.py --validate-workflow` with exact inputs and assistant labels. A future train command still requires user approval and hardware measurements.

Use `node acceptance/verification/verify-workflow-multilingual-seed.mjs` on the host with the installed Rust compiler. Reproduce the encoding with the existing 640-token CPU preflight. Receipts are `D:/AI/OpenCode-FineTuning/workflow-rust-cpu-preflight-20261210.jsonl` and `D:/AI/OpenCode-FineTuning/workflow-rust-pilot-readback-20261210.jsonl`. The expanded artifact is `D:/AI/OpenCode-FineTuning/workflow-640-encoded-rust-20261210.json`.
