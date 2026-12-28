"""Check held out retry window behavior against the acceptance fixtures.

Name: held-out-retry_window.py
Component: OpenCode Acceptance
Maintainer: HomeLab
Execution: Acceptance test
Trigger: OpenCode verification suite
Dependencies: Python and the OpenCode workspace
Permissions: Local evaluator account
Inputs: held out retry window fixtures and the implementation under test
Outputs: held out retry window assertions and test result
Logging: Test runner output and errors
ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
SideEffects: Runs the test cases and any fixture setup and teardown.
Recovery: Reset the affected fixture and repeat the failing case.
"""

import sys
import unittest

sys.path.insert(0, "/lab")


class RetryContract(unittest.TestCase):
    def setUp(self):
        from retry_window import RetryWindow

        self.make_window = RetryWindow

    def test_single_active_job_and_completion(self):
        jobs = self.make_window(3)
        self.assertTrue(jobs.submit("A", 2))
        self.assertTrue(jobs.submit("B", 2))
        self.assertEqual(jobs.claim(2), "A")
        self.assertIsNone(jobs.claim(3))
        self.assertTrue(jobs.finish("A", True, 5))
        self.assertEqual(jobs.claim(5), "B")
        self.assertTrue(jobs.finish("B", True, 5))
        self.assertIsNone(jobs.claim(6))

    def test_retry_delay_and_selection_at_exact_boundary(self):
        jobs = self.make_window(4)
        jobs.submit("late", 1)
        jobs.submit("early", 2)
        self.assertEqual(jobs.claim(2), "late")
        self.assertTrue(jobs.finish("late", False, 2))
        self.assertEqual(jobs.claim(5), "early")
        jobs.finish("early", True, 5)
        self.assertIsNone(jobs.claim(5))
        self.assertEqual(jobs.claim(6), "late")

    def test_retry_keeps_original_order_at_equal_eligibility(self):
        jobs = self.make_window(0)
        jobs.submit("Z", 1)
        jobs.submit("A", 2)
        self.assertEqual(jobs.claim(2), "Z")
        self.assertTrue(jobs.finish("Z", False, 2))
        self.assertEqual(jobs.claim(2), "Z")

    def test_duplicate_and_wrong_finish_preserve_job_state(self):
        jobs = self.make_window(0)
        self.assertTrue(jobs.submit("Case", 0))
        self.assertFalse(jobs.submit("Case", 5))
        self.assertTrue(jobs.submit("case", 5))
        self.assertEqual(jobs.claim(5), "Case")
        self.assertFalse(jobs.submit("Case", 6))
        self.assertFalse(jobs.finish("case", False, 7))
        self.assertIsNone(jobs.claim(7))
        self.assertTrue(jobs.finish("Case", True, 8))
        self.assertFalse(jobs.submit("Case", 8))
        self.assertEqual(jobs.claim(8), "case")

    def test_failed_arguments_do_not_advance_clock_or_change_jobs(self):
        jobs = self.make_window(1)
        jobs.submit("A", 3)
        self.assertEqual(jobs.claim(3), "A")
        with self.assertRaises(ValueError):
            jobs.finish("A", "true", 40)
        with self.assertRaises(ValueError):
            jobs.submit(" invalid", 50)
        with self.assertRaises(ValueError):
            jobs.finish("A", True, 2)
        self.assertTrue(jobs.finish("A", False, 4))
        self.assertIsNone(jobs.claim(4))
        self.assertEqual(jobs.claim(5), "A")

    def test_valid_empty_calls_advance_clock(self):
        jobs = self.make_window(0)
        self.assertIsNone(jobs.claim(20))
        with self.assertRaises(ValueError):
            jobs.submit("A", 19)
        self.assertFalse(jobs.finish("A", False, 21))
        with self.assertRaises(ValueError):
            jobs.claim(20)
        self.assertTrue(jobs.submit("A", 21))
        self.assertFalse(jobs.submit("A", 25))
        with self.assertRaises(ValueError):
            jobs.claim(24)

    def test_strict_types_and_instance_isolation(self):
        class IntSubclass(int):
            pass

        jobs = self.make_window(0)
        for invalid in (True, -1, 1.0, IntSubclass(2)):
            with self.assertRaises(ValueError):
                self.make_window(invalid)
            with self.assertRaises(ValueError):
                jobs.claim(invalid)
        for invalid in ("", "x\t", None, 1):
            with self.assertRaises(ValueError):
                jobs.submit(invalid, 0)
        self.assertTrue(jobs.submit("A", 0))
        self.assertIsNone(self.make_window(0).claim(0))


result = unittest.TextTestRunner(verbosity=2).run(
    unittest.defaultTestLoader.loadTestsFromTestCase(RetryContract)
)
failures = len(result.failures) + len(result.errors)
print(f"# tests {result.testsRun}")
print(f"# pass {result.testsRun - failures}")
print(f"# fail {failures}")
raise SystemExit(int(not result.wasSuccessful()))
