"""Check held out inventory feed behavior against the acceptance fixtures.

Name: held-out-inventory-feed.py
Component: OpenCode Acceptance
Maintainer: HomeLab
Execution: Acceptance test
Trigger: OpenCode verification suite
Dependencies: Python and the OpenCode workspace
Permissions: Local evaluator account
Inputs: held out inventory feed fixtures and the implementation under test
Outputs: held out inventory feed assertions and test result
Logging: Test runner output and errors
ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
SideEffects: Runs the test cases and any fixture setup and teardown.
Recovery: Reset the affected fixture and repeat the failing case.
"""

import sys
import unittest

sys.path.insert(0, "/lab")
from inventory_feed import apply_feed
from inventory_store import Inventory


class InventoryFeedBehavior(unittest.TestCase):
    def test_csv_quoting_and_case_preservation(self):
        stock = Inventory({"BOX,1": 5})
        self.assertEqual(apply_feed(iter(['sku,delta\n', '" BOX,1 ",-2\n',
                                          '"box,1",+04\n']), stock), 2)
        self.assertEqual(stock.snapshot(), {"BOX,1": 3, "box,1": 4})

    def test_requires_exact_header_and_column_count(self):
        for lines in ([], ["delta,sku\n", "2,A\n"], ["sku,delta,x\n"],
                      ["sku,delta\n", "A\n"], ["sku,delta\n", "A,2,x\n"],
                      ["sku,delta\n", '"A,2\n']):
            with self.subTest(lines=lines):
                stock = Inventory({"A": 1})
                with self.assertRaises(ValueError):
                    apply_feed(iter(lines), stock)
                self.assertEqual(stock.snapshot(), {"A": 1})

    def test_malformed_numbers_and_blank_sku(self):
        for row in (" ,2\n", "A,2_000\n", "A,１２\n", "A,2.0\n", "A,+\n", "A,\n", "A, \n"):
            with self.subTest(row=row):
                stock = Inventory({"A": 1})
                with self.assertRaises(ValueError):
                    apply_feed(["sku,delta\n", "A,1\n", row], stock)
                self.assertEqual(stock.snapshot(), {"A": 1})

    def test_empty_batch_and_explicit_zero(self):
        stock = Inventory({"A": 1})
        self.assertEqual(apply_feed(["sku,delta\n"], stock), 0)
        self.assertEqual(apply_feed(["sku,delta\n", "A,-1\n", "Z,0\n"], stock), 2)
        self.assertEqual(stock.snapshot(), {"A": 0, "Z": 0})

    def test_validation_and_atomicity_at_store_boundary(self):
        for bad in (("X", True), ("X", 1.0), (" X", 1), ("", 1), (1, 1)):
            with self.subTest(bad=bad):
                stock = Inventory({"A": 1})
                with self.assertRaises(ValueError):
                    stock.apply(iter([("N", 2), bad]))
                self.assertEqual(stock.snapshot(), {"A": 1})

    def test_underflow_is_rejected_before_later_credit(self):
        stock = Inventory({"A": 1})
        with self.assertRaises(ValueError):
            stock.apply(iter([("N", 3), ("A", -2), ("A", 5)]))
        self.assertEqual(stock.snapshot(), {"A": 1})

    def test_initial_and_snapshot_have_independent_ownership(self):
        initial = {"A": 5}
        stock = Inventory(initial)
        initial["A"] = 1
        stock.snapshot()["A"] = 2
        stock.apply(iter([("A", -3), ("A", 7)]))
        self.assertEqual(stock.snapshot(), {"A": 9})
        self.assertEqual(initial, {"A": 1})


if __name__ == "__main__":
    unittest.main(verbosity=2)
