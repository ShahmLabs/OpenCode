# OpenCode baseline results

Evaluator checkpoint for December 8, 2026. [Final acceptance](FINAL-ACCEPTANCE.md) tracks the open gates.

## Fixture verification

The restored ZIP matched SHA-256 `32C5C968A8AA300029A294B143F51F8C912B22CD39139116A67EB9045E1A11C4`. Its original workspace has a per-file SHA-256 manifest. On a separate copy, Node v26.14.0 returned **7 passed, 0 failed** for `npm.cmd test`. The package's `npm.cmd run check` also passed. The baseline assertions exercise expected application behavior. Component verdicts require separate OpenCode sessions and artifacts.

The pristine source, manifest, evaluator files and raw evidence are outside the repository under `%LOCALAPPDATA%/OpenCode-Acceptance/2026-12-08`. Only a verified copy of the workspace belongs in an agent session. Run [Restore-Fixture.ps1](Restore-Fixture.ps1) from the evaluator side to check the snapshot and prepare a fresh copy. The first extraction attempts failed while the archive was absent. Extraction succeeded after the user restored the original archive.

## Local inference identity

| Source | Observed evidence |
| --- | --- |
| OpenCode | v2.4.5. Selected route `ollama/DavidAU/Qwen3.8-27B-Turbo-Fable-Cold-Fusion:iq4_xs` at loopback `/v1`. Effective profile limits context and input to 131,072. |
| AWAC and Ollama `/api/ps` | Loaded CUDA0 runner, IQ4_XS, 131,072 context, qwen35, 27.3B, digest `b0ea21f0484288689102d58e3ac3f45528dd5b42441627b4cab1df027d6aa10b`. |
| Ollama `/api/tags` and `/api/show` | The same alias resolves to installed Q4_K_M, digest `bdc5e13cd1645bc409e95a7d9e864dc3ce3e5fe5beeb24a43c193e8041edd3e0`. The installed metadata reports base name Huihui-Qwen3.8, `abliterated`, GPT-2 tokenizer implementation and qwen35 pretokenizer. Installed template SHA-256 is `B507B9C2F6CA642BFFCD06665EA7C91F235FD32DAEEFDF875A0F938DB05FB315`. The loaded template remains unverified. |

The active digest exactly matches the SHA-256 of DavidAU's 15,534,067,200-byte TBrill MTP IQ4_XS artifact at revision `c5d70cf08a2b0e4671e17cf2cc0ce3d822eae83a`. The AWAC deployment candidate independently pins the same filename, length and hash. [Publisher artifact](https://huggingface.co/DavidAU/Qwen3.8-27B-TURBO-Fable-Cold-Fusion-735-882-Heretic-Uncensored-NEO-CODER-MAX-MTP-GGUF/blob/c5d70cf08a2b0e4671e17cf2cc0ce3d822eae83a/Qwen3.8-27B-TBrill-TurboFCFusion-735-882-Here-Uncen-NEO-CODER-MAX-MTP-IQ4_XS.gguf).

The gateway smoke test used `/api/generate`, `think=false`, a maximum of 64 generated tokens and a synthetic arithmetic prompt without tools. It returned the expected one-line JSON. Decode was 34.21 tokens/s over seven tokens and wall time was 0.780 seconds. The active digest, context and residency epoch matched before and after. See [benchmark comparison](BENCHMARK-COMPARISON.md) for scope.

After the administrator deployed the authorized [AWAC reserve change](ROLLBACK.md), AWAC attempted a 128K reload and restored the RTX 4B runner. The next attempt loaded the exact pinned 27B at 65,536 tokens, with Ollama reporting 18,217,627,648 bytes of device residency. AWAC reported the 27B on CUDA0 and the 4B on the Intel backend. Subsequent host baseline sessions use this 64K runtime condition. The test profile kept its original advertised limit of 131,072 tokens. This distinction matters when comparing context limits or performance.

## Component status

01 Cloudflare Security Audit and 02 Guardian remain **PARTIAL** based on earlier evidence supplied by the user. After the user waived the disposable guest requirement, seven fresh host sessions were launched. Fallow passed. Agent Scan failed the instruction-adherence gate. OSV Scanner and Kali WSL were blocked at tool execution. Open Code Review exercised its delegate CLI but did not finish the review. The next two sessions were rejected by the local provider while AWAC held the 27B model for memory pressure. See [individual results](INDIVIDUAL-TEST-RESULTS/README.md) for component evidence and [trace index](EXECUTION-TRACES/README.md) for trace locations.

The host 64K run reached a recorded verdict for every component. Across all 20, including the two prior partial results, the ledger has **2 PASS, 7 PARTIAL, 2 FAIL and 9 BLOCKED**. The named Claude Red component and an isolated Windows-MCP desktop were unavailable before submission. During Impeccable, AWAC stopped the model for memory pressure with host RAM sampled as low as 1,067 MiB. AWAC reloaded automatically. At the operator's request, the HEVC coordinator then acknowledged a cooperative drain, the active HEVC ticket reached zero and the Impeccable retry completed. Runtime comparisons should account for that workload change.
