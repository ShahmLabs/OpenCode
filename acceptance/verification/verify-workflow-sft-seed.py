"""Verify the authored, local Python seed without loading a model or starting training."""

from copy import deepcopy
import json
from pathlib import Path
import re
import unittest


ROOT = Path(__file__).resolve().parents[1]


def load_examples(filename):
    return [json.loads(line) for line in (ROOT / filename).read_text(encoding="utf-8").splitlines()]


def normalize(text):
    return re.sub(r"\W+", " ", text.casefold()).strip()


EXAMPLES = load_examples("workflow-sft-seed.jsonl")
CASES = {
    "archive-time-boundaries": ("read_operator_time", [
        ((" \t2024-03-01T00:30:00+01:00\n",), "2024-02-29T23:30:00Z"),
        (("2025-01-01T00:30:00-02:30",), "2025-01-01T03:00:00Z"),
        (("0001-01-01T00:00:00+00:01",), None),
        (("2025-02-29T12:00:00Z",), None),
        (("2025-01-01T12:00:00+01:99",), None),
        (("2025-01-01T12:00:00.000Z",), None),
        ((20250101,), None),
    ]),
    "proof-text-boundaries": ("read_preview", [
        (("wide \r\n\tnarrow\rthird\n",), "wide \n\tnarrow\nthird\n"),
        (("line\rfinal ",), "line\nfinal "),
        (("first\0second",), None),
        (("",), ""),
        ((b"ab",), None),
    ]),
    "run-gate": ("decide", [
        ((["lint", "test"], {"lint": "pass", "test": "pass", "optional": "fail"}, 0), "pass"),
        ((["lint", "test"], {"lint": "pass"}, 0), "incomplete"),
        ((["lint"], {"lint": "inconclusive"}, 1), "fail"),
        (([], {"lint": "pass"}, 0), "incomplete"),
    ]),
    "all-suites": ("summarize", [
        (([],), {"passing": 0, "failing": 0, "skipped": 0, "verified": False}),
        (([{"passing": 2, "failing": 0, "skipped": 0}],),
         {"passing": 2, "failing": 0, "skipped": 0, "verified": True}),
        (([{"passing": 1, "failing": 0, "skipped": 2}, {"passing": 3, "failing": 1, "skipped": 0}],),
         {"passing": 4, "failing": 1, "skipped": 2, "verified": False}),
    ]),
    "migration-proof": ("migration_state", [
        ((["one", "two"], ["one", "two"], ["one", "two"]), "complete"),
        ((["two", "one"], ["one", "two"], ["one", "two"]), "inconsistent"),
        ((["one"], [], ["one"]), "incomplete"),
        (([], [], []), "incomplete"),
    ]),
    "document-snapshot": ("reusable", [
        (({"a": "x", "b": "y"}, {"b": "y", "a": "x"}), True),
        (({"a": "x"}, {"a": "x", "b": "y"}), False),
        (({"a": ""}, {"a": ""}), False),
        (({"a": "x"}, {"a": "y"}), False),
    ]),
    "deployment-readback": ("confirm", [
        ((True, {"interval": 40}, {"interval": 40}), "confirmed"),
        ((True, {"interval": 4}, {"interval": 40}), "unverified"),
        ((True, None, {}), "unverified"),
        ((False, {"interval": 40}, {"interval": 40}), "write_failed"),
    ]),
    "citation-selection": ("current_claim", [
        (([{"claim": "old", "revision": 1, "verified": True},
           {"claim": "new", "revision": 2, "verified": True}], 2), "new"),
        (([{"claim": "one", "revision": 2, "verified": True},
           {"claim": "two", "revision": 2, "verified": True}], 2), None),
        (([{"claim": "unconfirmed", "revision": 2, "verified": False}], 2), None),
    ]),
    "executor-handoff": ("next_action", [
        (("denied", 0), "stop"), (("timeout", 0), "retry"),
        (("timeout", 1), "inspect"), (("invalid", 2), "correct_input"),
        (("done", 0), "finish"), (("unknown", 0), "inspect"),
    ]),
    "probe-deadline": ("may_retry", [
        (("connection_reset", 1, 5), True), (("timeout", 1, 4.99), False),
        (("timeout", 2, 10), False), (("denied", 1, 20), False),
        (("nonzero_exit", 1, 20), False),
    ]),
    "revision-conflict": ("resolution", [
        (("conflict", 1, None), "reread"), (("conflict", 2, None), "inspect"),
        (("uncertain", 1, "txn-4"), "status_lookup"), (("uncertain", 1, " "), "inspect"),
        (("denied", 1, "txn-4"), "stop"),
    ]),
    "label-checksum": ("valid_label", [
        (("12345670",), True), (("76543214",), True), (("00000000",), True),
        (("12345671",), False), (("1234567０",), False), ((12345670,), False),
    ]),
    "catalog-merge": ("merge_labels", [
        (([["a", "old"], ["b", "blue"]], [["c", "new"], ["a", "fresh"], ["c", "changed"]]),
         [["a", "fresh"], ["b", "blue"], ["c", "changed"]]),
        (([], [["x", "1"], ["x", "2"]]), [["x", "2"]]),
        (([["a", "keep"]], []), [["a", "keep"]]),
    ]),
    "quoted-comment": ("comment_start", [
        (('x="#" # outside',), 6), ((r'"a\"#b" # tail',), 8),
        (('"unfinished # text',), None), ((r'\# outside',), 1), (("",), None),
    ]),
}

SECONDARY_CASES = {
    "archive-time-boundaries": ("accept_archive_time", [
        (("2025-01-01T12:00:00Z",), "2025-01-01T12:00:00Z"),
        (("2025-01-01T12:00:00+00:00",), None),
        (("2025-01-01T12:00:00Z ",), None),
        (("2025-01-01T24:00:00Z",), None),
    ]),
    "proof-text-boundaries": ("seal_print_proof", [
        (("wide \n\tnarrow",), "wide \n\tnarrow"),
        (("proof\r\n",), None),
        (("proof\rnext",), None),
        (("first\0second",), None),
        (("",), ""),
    ]),
}


class SeedVerification(unittest.TestCase):
    def test_disjoint_families_and_unique_examples(self):
        ids = {row["id"] for row in EXAMPLES}
        self.assertEqual(len(ids), len(EXAMPLES))
        self.assertEqual(ids, set(CASES))
        self.assertEqual({row["split"] for row in EXAMPLES}, {"train", "validation"})
        train, validation = ({row["family"] for row in EXAMPLES if row["split"] == split}
                             for split in ("train", "validation"))
        self.assertTrue(train and validation)
        self.assertFalse(train & validation)
        prompts = [normalize(row["prompt"]) for row in EXAMPLES]
        self.assertEqual(len(set(prompts)), len(prompts))
        existing = {normalize(row["prompt"]) for row in load_examples("pilot-sft-data.jsonl")}
        self.assertFalse(existing & set(prompts))
        for row in EXAMPLES:
            for pattern in ("*-prompt.md", "*-debug-turns.json"):
                for fixture in (ROOT / "held-out").glob(pattern):
                    self.assertNotIn(normalize(row["prompt"]), normalize(fixture.read_text(encoding="utf-8")))

    def test_authored_answers_against_independent_cases(self):
        for row in EXAMPLES:
            scope = {}
            exec(compile(row["answer"], row["id"], "exec"), scope)
            for name, cases in (CASES[row["id"]], SECONDARY_CASES.get(row["id"], (None, []))):
                for args, expected in cases:
                    with self.subTest(example=row["id"], function=name, args=str(args)[:90]):
                        local = deepcopy(args)
                        self.assertEqual(scope[name](*local), expected)
                        self.assertEqual(local, args)


if __name__ == "__main__":
    unittest.main()
