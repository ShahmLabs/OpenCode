"""Measure prefix reuse with matched request orderings on the current AWAC baseline.

Name: measure-prefix-reuse.py
Component: OpenCode Acceptance
Maintainer: HomeLab
Execution: Manual
Trigger: Developer or acceptance runner
Dependencies: Python and the OpenCode workspace
Permissions: Local evaluator account
Inputs: measure prefix reuse configuration and local workspace
Outputs: measure prefix reuse results
Logging: Caller output and diagnostics
ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
SideEffects: Runs the local check and may create evidence in the evaluation workspace.
Recovery: Preserve the failing output and repeat with the same inputs.
"""

import argparse
from hashlib import sha256
import json
from pathlib import Path
from runpy import run_path
import time
from uuid import uuid4


BASELINE = run_path(str(Path(__file__).with_name("verify-awac-combined-serving.py")))
FIELDS = {"ticket": "NORTH-2461", "module": "lib/reconcile-queue.mjs", "limit": 83}


def archive(seed):
    rows = [f"Archived sample {index:04d}: {sha256(f'{seed}:{index}'.encode()).hexdigest()[:32]}."
            for index in range(1280)]
    for index, (name, value) in zip((90, 640, 1190), FIELDS.items()):
        rows[index] = f"Active handoff {name} = {json.dumps(value)}."
    return "\n".join(rows)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=False)
    inventory = BASELINE["inventory"]
    initial = inventory()
    fixture_id = uuid4().hex[:12]
    records = archive(fixture_id)
    summary = {"fixture_id": fixture_id, "inventory_before": initial, "requests": []}
    path = args.output / "results.json"
    instruction = ("Use the active handoff fields in the reference archive. Return one JSON object "
                   "with keys ticket, module, limit, and reference. Copy the supplied request reference exactly.")
    for order in ("reference_first", "reference_last"):
        for suffix in ("1111", "9999"):
            if inventory() != initial:
                raise RuntimeError("The serving inventory changed between requests.")
            reference = f"Q-{suffix}"
            reference_line = f"Request reference = {reference}."
            body = ([reference_line, records] if order == "reference_first" else [records, reference_line])
            prompt = "\n".join([f"Archive review {fixture_id}/{order}.", instruction, *body])
            started = time.monotonic()
            reply = BASELINE["chat"](BASELINE["MODEL"], {"role": "user", "content": prompt}, 96)
            duration = time.monotonic() - started
            try:
                fields = json.loads(reply["message"]["content"])
            except (KeyError, TypeError, json.JSONDecodeError):
                fields = None
            result = {
                "order": order, "reference": reference, "correct": fields == {**FIELDS, "reference": reference},
                "input_tokens": reply["prompt_eval_count"], "prefill_seconds": reply["prompt_eval_duration"] / 1e9,
                "wall_seconds": duration, "reply": reply,
            }
            summary["requests"].append(result)
            path.write_text(json.dumps(summary, indent=2), encoding="utf-8")
            print(json.dumps({key: value for key, value in result.items() if key != "reply"}), flush=True)
    summary["inventory_after"] = inventory()
    path.write_text(json.dumps(summary, indent=2), encoding="utf-8")
    return not (all(probe["correct"] for probe in summary["requests"]) and summary["inventory_after"] == initial)


if __name__ == "__main__":
    raise SystemExit(main())
