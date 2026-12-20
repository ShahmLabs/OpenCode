"""Replay the local synthetic tool trajectories without a model or external access.

Name: verify-tool-trajectory-seed.py
Component: OpenCode Acceptance
Maintainer: HomeLab
Execution: Manual
Trigger: Developer or acceptance runner
Dependencies: Python and the OpenCode workspace
Permissions: Local evaluator account
Inputs: verify tool trajectory seed configuration and local workspace
Outputs: verify tool trajectory seed results
Logging: Caller output and diagnostics
ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
SideEffects: Runs the local check and may create evidence in the evaluation workspace.
Recovery: Preserve the failing output and repeat with the same inputs.
"""

import argparse
import csv
from datetime import datetime
from decimal import Decimal
from hashlib import sha256
from io import StringIO
import json
from pathlib import Path
import re
import sys
import unittest


ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "workflow-tool-seed.jsonl"
FILES = {"manifest-a": b"assets\nmanual.pdf\n", "manifest-b": b"assets\nmanual.pdf\r\n"}
TABLE = 'seat|hours|note\nH1|2|"Main|west"\nH2|5|East\n'
LOG = b"width=30\nready=1\n"
EVENTS = {"intake": "2042-01-03T05:58:00+00:00", "handoff": "2042-01-03T06:03:30+00:00"}


def sha256_artifact(artifact):
    return {"sha256": sha256(FILES[artifact]).hexdigest()}


def sum_fixture_hours(delimiter):
    rows = list(csv.DictReader(StringIO(TABLE), delimiter=delimiter))
    if not rows or "hours" not in rows[0]:
        return {"error": "missing_hours_column"}
    return {"hours": sum(int(row["hours"]) for row in rows)}


def check_transcription(stage):
    if stage == "preview":
        return {"phase": "planned", "checked": 0}
    if stage == "verification":
        return {"phase": "completed", "checked": 8, "mismatches": 1}
    raise ValueError(stage)


def read_event(event):
    return {"timestamp": EVENTS[event]}


def read_fixture_bytes(start, stop):
    return {"text": LOG[start:stop].decode("ascii")}


def quantize_fixture_duration(seconds):
    return {"milliseconds": int(Decimal(seconds) * 1000)}


def read_calibration_check(axis):
    return {
        "horizontal": {"axis": "horizontal", "completed": True, "passed": True},
        "vertical": {"axis": "vertical", "completed": False, "passed": None},
    }[axis]


def read_caption_audit(record):
    return {
        "current": {"revision": 19},
        "receipt": {"revision": 18, "completed": True, "passed": True},
    }[record]


def schema(function, description, **properties):
    return {
        "type": "function",
        "function": {
            "name": function.__name__, "description": description,
            "parameters": {
                "type": "object", "required": list(properties),
                "properties": {name: {"type": kind} for name, kind in properties.items()},
                "additionalProperties": False,
            },
        },
    }


FUNCTIONS = {
    function.__name__: (function, tool)
    for function, tool in (
        (sha256_artifact, schema(sha256_artifact, "Compute SHA-256 over the named fixture bytes.", artifact="string")),
        (sum_fixture_hours, schema(sum_fixture_hours, "Parse the fixture table with the supplied delimiter and sum hours.", delimiter="string")),
        (check_transcription, schema(check_transcription, "Read the preview or verification receipt.", stage="string")),
        (read_event, schema(read_event, "Read the timestamp of the named event from the fixture.", event="string")),
        (read_fixture_bytes, schema(read_fixture_bytes, "Read the half-open byte range from the settings fixture.", start="integer", stop="integer")),
        (quantize_fixture_duration, schema(quantize_fixture_duration, "Convert a decimal seconds string into truncated integer milliseconds.", seconds="string")),
        (read_calibration_check, schema(read_calibration_check, "Read the recorded outcome of a named plotter calibration check.", axis="string")),
        (read_caption_audit, schema(read_caption_audit, "Read the current caption revision or its saved accessibility receipt.", record="string")),
    )
}

CASES = {
    "manifest-bytes": ("train", "artifact-integrity", sha256_artifact,
                       [{"artifact": "manifest-a"}, {"artifact": "manifest-b"}], {"identical": False}),
    "venue-hours": ("train", "delimited-parser-recovery", sum_fixture_hours,
                    [{"delimiter": ","}, {"delimiter": "|"}], {"hours": 7}),
    "transcription-receipt": ("train", "verification-receipts", check_transcription,
                              [{"stage": "preview"}, {"stage": "verification"}], {"verified": False, "checked": 8}),
    "handoff-elapsed": ("train", "elapsed-event-time", read_event,
                        [{"event": "intake"}, {"event": "handoff"}], {"elapsed_seconds": 330}),
    "settings-slice": ("validation", "byte-range-selection", read_fixture_bytes,
                       [{"start": 0, "stop": 8}, {"start": 9, "stop": 16}], {"width": 30, "ready": 1}),
    "timer-quantum": ("validation", "decimal-timer-conversion", quantize_fixture_duration,
                      [{"seconds": "0.041999"}, {"seconds": "1.000001"}], {"min_ms": 41, "max_ms": 1000}),
    "plotter-calibration-scope": ("train", "partial-check-coverage", read_calibration_check,
                                  [{"axis": "horizontal"}, {"axis": "vertical"}],
                                  {"ready": False, "unchecked": ["vertical"]}),
    "exhibit-caption-revision": ("validation", "revision-bound-checks", read_caption_audit,
                                 [{"record": "current"}, {"record": "receipt"}],
                                 {"verified": False, "current_revision": 19, "receipt_revision": 18}),
}


def reference_check(case, actual):
    if case == "manifest-bytes":
        return {"identical": actual[0]["sha256"] == actual[1]["sha256"]}
    if case == "venue-hours":
        assert actual[0]["error"] == "missing_hours_column"
        return actual[1]
    if case == "transcription-receipt":
        assert actual[0]["phase"] == "planned"
        result = actual[1]
        return {"verified": result["phase"] == "completed" and result["mismatches"] == 0,
                "checked": result["checked"]}
    if case == "handoff-elapsed":
        start, end = (datetime.fromisoformat(item["timestamp"]) for item in actual)
        return {"elapsed_seconds": int((end - start).total_seconds())}
    if case == "settings-slice":
        return {key: int(value) for key, value in (item["text"].split("=") for item in actual)}
    if case == "timer-quantum":
        values = [item["milliseconds"] for item in actual]
        return {"min_ms": min(values), "max_ms": max(values)}
    if case == "plotter-calibration-scope":
        return {"ready": all(row["completed"] and row["passed"] is True for row in actual),
                "unchecked": [row["axis"] for row in actual if not row["completed"]]}
    if case == "exhibit-caption-revision":
        current, receipt = actual
        return {"verified": receipt["completed"] and receipt["passed"] and current["revision"] == receipt["revision"],
                "current_revision": current["revision"], "receipt_revision": receipt["revision"]}
    raise KeyError(case)


class TrajectoryVerification(unittest.TestCase):
    def test_closed_scope_and_exact_transcripts(self):
        examples = [json.loads(line) for line in DATA.read_text(encoding="utf-8").splitlines()]
        self.assertCountEqual([row["id"] for row in examples], CASES)
        families = {}
        for row in examples:
            case = row["id"]
            with self.subTest(case=case):
                split, family, function, arguments, answer = CASES[case]
                self.assertEqual((row["split"], row["family"]), (split, family))
                self.assertEqual(families.setdefault(family, split), split)
                self.assertEqual(row["tools"], [FUNCTIONS[function.__name__][1]])
                messages = row["messages"]
                self.assertEqual([msg["role"] for msg in messages], ["user"] + ["assistant", "tool"] * len(arguments) + ["assistant"])
                actual = []
                for index, params in enumerate(arguments):
                    attempt, result = messages[index * 2 + 1:index * 2 + 3]
                    self.assertEqual(len(attempt["tool_calls"]), 1)
                    call = attempt["tool_calls"][0]
                    self.assertEqual(call["id"], f"call_{index + 1}")
                    self.assertEqual(call["type"], "function")
                    self.assertEqual(call["function"]["name"], function.__name__)
                    self.assertEqual(call["function"]["arguments"], params)
                    self.assertEqual(result["tool_call_id"], call["id"])
                    tool_result = function(**params)
                    self.assertEqual(json.loads(result["content"]), tool_result)
                    actual.append(tool_result)
                self.assertEqual(reference_check(case, actual), answer)
                self.assertEqual(json.loads(messages[-1]["content"]), answer)

    def test_prompts_and_families_stay_separate_from_existing_data(self):
        def normalize(value):
            return re.sub(r"\W+", " ", value.casefold()).strip()

        examples = [json.loads(line) for line in DATA.read_text(encoding="utf-8").splitlines()]
        prompts = [normalize(row["messages"][0]["content"]) for row in examples]
        self.assertEqual(len(set(prompts)), len(prompts))
        for filename in ("workflow-sft-seed.jsonl", "workflow-multilingual-seed.jsonl", "pilot-sft-data.jsonl"):
            for line in (ROOT / filename).read_text(encoding="utf-8").splitlines():
                other = json.loads(line)
                self.assertNotIn(normalize(other["prompt"]), prompts)
                self.assertNotIn(other["family"], {row["family"] for row in examples})
        for fixture in (ROOT / "held-out").glob("*-prompt.md"):
            text = normalize(fixture.read_text(encoding="utf-8"))
            self.assertFalse(any(prompt in text for prompt in prompts))


def verify_template(checkpoint):
    from jinja2.sandbox import ImmutableSandboxedEnvironment
    from tokenizers import Tokenizer

    def raise_exception(message):
        raise ValueError(message)

    environment = ImmutableSandboxedEnvironment(trim_blocks=True, lstrip_blocks=True)
    environment.globals["raise_exception"] = raise_exception
    environment.filters["tojson"] = lambda value, **options: json.dumps(value, ensure_ascii=False, **options)
    template = environment.from_string((checkpoint / "chat_template.jinja").read_text(encoding="utf-8"))
    tokenizer = Tokenizer.from_file(str(checkpoint / "tokenizer.json"))
    eos_id = tokenizer.token_to_id("<|im_end|>")
    if eos_id is None:
        raise ValueError("The tokenizer has no Qwen message terminator.")
    for line in DATA.read_text(encoding="utf-8").splitlines():
        row = json.loads(line)
        expected_calls = len(CASES[row["id"]][3])
        rendered = template.render(messages=row["messages"], tools=row["tools"],
                                   add_generation_prompt=False, enable_thinking=False)
        if (rendered.count("<tool_response>\n") != expected_calls
                or rendered.count("<function=" + row["tools"][0]["function"]["name"] + ">") != expected_calls
                or not rendered.rstrip().endswith(row["messages"][-1]["content"] + "<|im_end|>")):
            raise ValueError(f"Tool transcript did not survive rendering for {row['id']}.")
        encoded = tokenizer.encode(rendered, add_special_tokens=False)
        roles = list(re.finditer(r"<\|im_start\|>(system|user|assistant)\n", rendered))
        assistant_eos = 0
        assistant_tokens = 0
        for index, marker in enumerate(roles):
            if marker[1] != "assistant":
                continue
            end = roles[index + 1].start() if index + 1 < len(roles) else len(rendered)
            response = [token for token, (lo, hi) in zip(encoded.ids, encoded.offsets)
                        if marker.end() <= lo < hi <= end]
            assistant_eos += response.count(eos_id)
            assistant_tokens += len(response)
        if assistant_eos != expected_calls + 1 or not 0 < assistant_tokens < len(encoded.ids):
            raise ValueError(f"Assistant token boundaries did not validate for {row['id']}.")
        print(f"{row['id']}: {len(encoded.ids)} total, {assistant_tokens} assistant tokens")


def verify_loss_masks(checkpoint, sequence_limit, export_workflow=None, *, expected_workflow=None):
    from transformers import AutoTokenizer, DataCollatorForSeq2Seq

    tokenizer = AutoTokenizer.from_pretrained(checkpoint, local_files_only=True, trust_remote_code=False)
    if tokenizer.eos_token != "<|im_end|>":
        raise ValueError("The tokenizer must use the Qwen message terminator.")
    scaffold = "<think>\n\n</think>\n\n"
    pilot_limit = json.loads((ROOT / "pilot-qlora.json").read_text(encoding="utf-8"))["training"]["sequenceLength"]
    limit = pilot_limit if sequence_limit is None else sequence_limit
    collate = DataCollatorForSeq2Seq(tokenizer, label_pad_token_id=-100, return_tensors="np")
    all_fit = True
    workflow = {"train": [], "validation": []}
    corpus_hashes = {}
    for corpus in ("pilot-sft-data.jsonl", "workflow-sft-seed.jsonl", "workflow-multilingual-seed.jsonl", "workflow-tool-seed.jsonl"):
        checks = []
        examples = []
        source = ROOT / corpus
        source_text = source.read_text(encoding="utf-8")
        exporting = (export_workflow is not None or expected_workflow is not None) and corpus != "pilot-sft-data.jsonl"
        if exporting:
            source_bytes = source.read_bytes()
            if source_bytes.decode("utf-8").splitlines() != source_text.splitlines():
                raise ValueError(f"Corpus changed during verification: {corpus}")
            corpus_hashes[corpus] = sha256(source_bytes).hexdigest()
        for line in source_text.splitlines():
            row = json.loads(line)
            identifier = row.get("id", f"{row['split']}-{len(checks) + 1}")
            messages = row.get("messages") or [
                {"role": "user", "content": row["prompt"]}, {"role": "assistant", "content": row["answer"]},
            ]
            count = sum(item["role"] == "assistant" for item in messages)
            rendered = tokenizer.apply_chat_template(messages, tools=row.get("tools"), tokenize=False,
                                                     add_generation_prompt=False, enable_thinking=False)
            markers = list(re.finditer(r"<\|im_start\|>(system|user|assistant)\n", rendered))
            if len(markers) != rendered.count("<|im_start|>"):
                raise ValueError(f"Unexpected role boundary in {identifier}.")
            spans = []
            for index, marker in enumerate(markers):
                boundary = markers[index + 1].start() if index + 1 < len(markers) else len(rendered)
                end = rendered.index(tokenizer.eos_token, marker.end(), boundary)
                if rendered[end + len(tokenizer.eos_token):boundary].strip():
                    raise ValueError(f"Content outside its message frame in {identifier}.")
                if marker[1] == "assistant":
                    if not rendered.startswith(scaffold, marker.end()):
                        raise ValueError(f"Unexpected thinking content in {identifier}.")
                    spans.append((marker.end() + len(scaffold), end + len(tokenizer.eos_token)))
            encoded = tokenizer(rendered, add_special_tokens=False, return_offsets_mapping=True)
            ids = encoded.input_ids
            if tokenizer.decode(ids, skip_special_tokens=False, clean_up_tokenization_spaces=False) != rendered:
                raise ValueError(f"Rendered text changed during tokenization for {identifier}.")
            labels = [-100] * len(ids)
            for start, end in spans:
                positions = [idx for idx, (lo, hi) in enumerate(encoded.offset_mapping) if lo < end and hi > start]
                if any(not start <= encoded.offset_mapping[idx][0] < encoded.offset_mapping[idx][1] <= end for idx in positions):
                    raise ValueError(f"A token crosses the assistant label boundary in {identifier}.")
                chosen = [ids[idx] for idx in positions]
                if chosen.count(tokenizer.eos_token_id) != 1 or chosen[-1] != tokenizer.eos_token_id or len(chosen) < 2:
                    raise ValueError(f"Missing assistant body or terminator in {identifier}.")
                if tokenizer.decode(chosen, skip_special_tokens=False, clean_up_tokenization_spaces=False) != rendered[start:end]:
                    raise ValueError(f"The supervised tokens differ from the assistant frame in {identifier}.")
                for idx in positions:
                    labels[idx] = ids[idx]
            if len(spans) != count or not 0 < labels.count(-100) < len(labels):
                raise ValueError(f"Missing assistant supervision or input masking in {identifier}.")
            examples.append({"input_ids": ids, "labels": labels})
            checks.append({"id": identifier, "split": row["split"], "tokens": len(ids),
                           "labeled": len(ids) - labels.count(-100), "assistant_turns": count})
            if exporting:
                workflow[row["split"]].append({"id": row["id"], "family": row["family"], "corpus": corpus,
                                               "input_ids": ids, "labels": labels})

        padded_by_split = {}
        for split in ("train", "validation"):
            split_examples = [example for example, check in zip(examples, checks) if check["split"] == split]
            padded_by_split[split] = {}
            for size in (1, 2, 4):
                padded_tokens = 0
                for start in range(0, len(split_examples), size):
                    rows = split_examples[start:start + size]
                    batch = collate(rows)
                    for row, ids, labels, attention in zip(rows, batch["input_ids"], batch["labels"],
                                                           batch["attention_mask"], strict=True):
                        if (ids[attention == 1].tolist() != row["input_ids"] or
                                labels[attention == 1].tolist() != row["labels"] or
                                (labels[attention == 0] != -100).any()):
                            raise ValueError(f"Padding changed the supervised tokens for {corpus}.")
                        padded_tokens += int((attention == 0).sum())
                padded_by_split[split][size] = padded_tokens
        over_limit = sum(row["tokens"] > limit for row in checks)
        all_fit &= over_limit == 0
        print(json.dumps({"corpus": corpus, "rows": len(checks), "sequence_limit": limit,
                          "longest": max(row["tokens"] for row in checks), "over_limit": over_limit,
                          "padding_tokens_by_split": padded_by_split, "examples": checks}))
    if (export_workflow is not None or expected_workflow is not None) and all_fit:
        train, validation = workflow.values()
        families = [{row["family"] for row in split} for split in workflow.values()]
        if not train or not validation or families[0] & families[1]:
            raise ValueError("Workflow export requires nonempty splits with disjoint task families.")
        if len({row["id"] for row in train + validation}) != len(train) + len(validation):
            raise ValueError("Workflow row IDs must be unique.")
        tokenizer_hashes = {name: sha256((checkpoint / name).read_bytes()).hexdigest()
                            for name in ("tokenizer.json", "tokenizer_config.json", "chat_template.jinja")}
        data = {"sequence_limit": limit, "eos_token_id": tokenizer.eos_token_id, "corpus_sha256": corpus_hashes,
                "tokenizer_sha256": tokenizer_hashes, "splits": workflow}
        payload = json.dumps(data, separators=(",", ":")) + "\n"
        if expected_workflow is not None and expected_workflow.read_bytes() != payload.encode("utf-8"):
            raise ValueError("Encoded workflow differs from the verified inputs and labels.")
        if export_workflow is not None:
            with export_workflow.open("x", encoding="utf-8", newline="\n") as destination:
                destination.write(payload)
    return all_fit


if __name__ == "__main__":
    parser = argparse.ArgumentParser(add_help=False)
    parser.add_argument("--checkpoint-tokenizer", type=Path)
    parser.add_argument("--loss-masks", action="store_true")
    parser.add_argument("--sequence-limit", type=int, help="Require every rendered row to fit without truncation")
    parser.add_argument("--export-workflow", type=Path, help="Write verified workflow token IDs and labels to a new JSON file")
    args, remaining = parser.parse_known_args()
    if args.loss_masks and not args.checkpoint_tokenizer:
        parser.error("--loss-masks needs the cached --checkpoint-tokenizer directory")
    if args.sequence_limit is not None and (not args.loss_masks or args.sequence_limit < 1):
        parser.error("--sequence-limit requires --loss-masks and a positive token limit")
    if args.export_workflow is not None:
        if args.sequence_limit is None:
            parser.error("--export-workflow requires an explicit --sequence-limit")
        if args.export_workflow.exists():
            parser.error("--export-workflow requires a new output file")
    result = unittest.main(argv=[sys.argv[0], *remaining], exit=False).result
    if not result.wasSuccessful():
        sys.exit(1)
    if args.checkpoint_tokenizer:
        verify_template(args.checkpoint_tokenizer)
    if args.loss_masks:
        all_fit = verify_loss_masks(args.checkpoint_tokenizer, args.sequence_limit, args.export_workflow)
        if args.sequence_limit is not None and not all_fit:
            sys.exit(1)
