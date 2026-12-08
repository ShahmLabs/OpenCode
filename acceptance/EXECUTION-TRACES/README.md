# Execution traces

Private trace root on the evaluation host is `%LOCALAPPDATA%/OpenCode-Acceptance/2026-12-08/EXECUTION-TRACES`.

| File | Evidence |
| --- | --- |
| `fixture-test.txt` | Evaluator-side `npm.cmd test`, seven tests passed |
| `fixture-check.txt` | Evaluator-side syntax verification |
| `gateway-smoke.json` | Request shape, reply, timing, active digest before and after and two GPU memory snapshots |
| `tool-version-probes.jsonl` | Four evaluator-side version calls and exit codes |
| `prep-failures.txt` | Extraction failures recorded during the archive's absence |
| `fallow-evaluator.json`, `fallow-evaluator.stderr.txt` | Evaluator-side analyzer evidence and unevaluated agent behavior |
| `osv-evaluator.json`, `osv-evaluator.stderr.txt`, `static-evaluator-exits.json` | Offline lockfile probe, missing advisory database and exit codes |

Keep agent stdout, stderr, JSON stream, session ID, sanitized session export, and any private raw export captured via the same server before shutdown. Preserve the tool arguments and results, approvals, skill invocations, timestamps, resource samples, generated files and final diff. For interactive skills, preserve the scripted answer and each prompt/response exchange. Run a preflight to verify capture completeness. Avoid forwarding raw traces to the agent or copying evaluator material into its guest.

The installed CLI advertises `run --standalone --format json --thinking --print-logs`, model selection via `--model`, and `session export --sanitize`. These capabilities were verified from help output. Full capture is unverified. Keep the private server available until export completes. Do not use `--auto`.
