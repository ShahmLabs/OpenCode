"""Exercise the installed AWAC MCP wait protocol without mutating a runner.

Name: test_awac_mcp_wait.py
Component: OpenCode Acceptance
Maintainer: HomeLab
Execution: Acceptance test
Trigger: OpenCode verification suite
Dependencies: Python and the OpenCode workspace
Permissions: Local evaluator account
Inputs: AWAC mcp wait fixtures and the implementation under test
Outputs: AWAC mcp wait assertions and test result
Logging: Test runner output and errors
ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
SideEffects: Runs the test cases and any fixture setup and teardown.
Recovery: Reset the affected fixture and repeat the failing case.
"""

from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch


SOURCE = Path(sys.argv.pop(1)).resolve()
SPEC = spec_from_file_location("awac_wait_under_test", SOURCE)
SERVER = module_from_spec(SPEC)
SPEC.loader.exec_module(SERVER)


class AwacWaitTest(unittest.TestCase):
    def setUp(self):
        self.now = 10
        self.queue = Mock(return_value={"accepted": True})
        self.progress = Mock(return_value={"state": "unloaded", "desired": False})
        self.models = Mock(return_value={})
        clock = SimpleNamespace(monotonic=lambda: self.now, sleep=self.advance)
        patches = patch.multiple(SERVER, _request=self.queue, _residency_progress=self.progress,
                                 _resident_models=self.models, time=clock)
        patches.start()
        self.addCleanup(patches.stop)

    def advance(self, seconds):
        self.now += seconds

    def test_confirmed_load_rollback_before_first_poll_returns_failure(self):
        result = SERVER.awac_set_27b("load", 131072, 12)
        self.queue.assert_called_once()
        self.assertEqual(result["wait"]["outcome"], "failed")
        self.assertEqual(self.now, 10)
        self.models.assert_not_called()

    def test_separate_wait_does_not_fail_an_idle_runner(self):
        result = SERVER.awac_wait_for_state("loaded", 131072, 12)
        self.queue.assert_not_called()
        self.assertEqual(result["outcome"], "timeout")
        self.assertEqual(self.now, 22)

    def test_confirmed_load_can_recover_from_a_pressure_hold(self):
        self.progress.side_effect = [
            {"state": "unloaded", "desired": False, "pressure_hold": True, "context": 131072},
            {"state": "loaded", "desired": True, "context": 131072},
        ]
        self.models.return_value = {SERVER.MODELS["27b"]: {
            "device": "CUDA0", "digest": SERVER.MODEL_27B_DIGEST, "context_length": 131072, "residency_epoch": 55,
        }}
        result = SERVER.awac_set_27b("load", 131072, 12)
        self.assertEqual(result["wait"]["outcome"], "reached")
        self.assertEqual(result["wait"]["model"]["residency_epoch"], 55)
        self.queue.assert_called_once()


if __name__ == "__main__":
    unittest.main()
