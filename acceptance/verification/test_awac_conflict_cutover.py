"""Exercise forward and failed AWAC diagnostics transactions without starting services.

Name: test_awac_conflict_cutover.py
Component: OpenCode Acceptance
Maintainer: HomeLab
Execution: Acceptance test
Trigger: OpenCode verification suite
Dependencies: Python and the OpenCode workspace
Permissions: Local evaluator account
Inputs: AWAC conflict cutover fixtures and the implementation under test
Outputs: AWAC conflict cutover assertions and test result
Logging: Test runner output and errors
ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
SideEffects: Runs the test cases and any fixture setup and teardown.
Recovery: Reset the affected fixture and repeat the failing case.
"""

from contextlib import nullcontext
from pathlib import Path
import runpy
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import Mock


class DiagnosticsCutover(unittest.TestCase):
    def setUp(self):
        self.release = runpy.run_path(str(Path(__file__).resolve().parents[1] /
                                          "deploy-awac-conflict-diagnostics.py"))
        self.switch = self.release["switch_release"]
        scratch = TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        root = self.root = Path(scratch.name)
        backup = root / "rollback"
        backup.mkdir()
        file = self.file = root / "module.py"
        file.write_bytes(b"original")
        self.calls = []
        installed = SimpleNamespace(
            wud_lock=nullcontext, identities=lambda: {"awac-gateway": "container"},
            create=lambda path, content: path.write_bytes(content),
            atomic=lambda path, content: path.write_bytes(content),
            coord=Mock(), drained=Mock(),
            docker=lambda *args: "awac-gateway",
            pipe=lambda action: {"mode": "maintenance", "target": None, "ready": True, "fault": False},
            task_set=Mock(), watchdog="watchdog",
        )
        self.awac = SimpleNamespace(
            installed=installed, STATE=root, stop_controller=Mock(), start_controller=Mock(),
            native_fence=Mock(), wait_for=lambda predicate, seconds: predicate(),
            recreate_gateway=Mock(side_effect=self.recreate),
        )

    def recreate(self, native, container_ids, *, immutable, manifest):
        self.calls.append((manifest, self.file.read_bytes()))

    def test_forward_keeps_backup_and_reopens_watchdog_after_verification(self):
        self.switch(self.awac, {self.file: b"original"}, {self.file: b"candidate"}, "old", "new", {})
        self.assertEqual(self.calls, [("new", b"candidate")])
        self.assertEqual((self.root / "rollback/module.py.before-conflict-diagnostics").read_bytes(), b"original")
        self.awac.installed.task_set.assert_called_once_with("watchdog", True)
        self.assertEqual(self.awac.native_fence.call_args.kwargs["manifest"], "new")

    def test_gateway_failure_restores_file_and_original_gateway(self):
        def fail_once(*args, **kwargs):
            self.recreate(*args, **kwargs)
            if kwargs["manifest"] == "new":
                raise RuntimeError("gateway recreate failed")

        self.awac.recreate_gateway.side_effect = fail_once
        with self.assertRaisesRegex(RuntimeError, "gateway recreate failed"):
            self.switch(self.awac, {self.file: b"original"}, {self.file: b"candidate"}, "old", "new", {})
        self.assertEqual(self.calls, [("new", b"candidate"), ("old", b"original")])
        self.assertEqual(self.file.read_bytes(), b"original")
        self.assertEqual(self.awac.native_fence.call_args.kwargs["manifest"], "old")

    def test_file_drift_prevents_cutover_before_stopping_controller(self):
        self.file.write_bytes(b"unreviewed")
        with self.assertRaisesRegex(RuntimeError, "drift"):
            self.switch(self.awac, {self.file: b"original"}, {self.file: b"candidate"}, "old", "new", {})
        self.awac.stop_controller.assert_not_called()
        self.awac.recreate_gateway.assert_not_called()

    def test_controller_failure_rolls_back_after_gateway_recreation(self):
        self.awac.start_controller.side_effect = [RuntimeError("controller failed to start"), None]
        with self.assertRaisesRegex(RuntimeError, "controller failed to start"):
            self.switch(self.awac, {self.file: b"original"}, {self.file: b"candidate"}, "old", "new", {})
        self.assertEqual(self.calls, [("new", b"candidate"), ("old", b"original")])
        self.assertEqual(self.file.read_bytes(), b"original")
        self.awac.installed.task_set.assert_called_once_with("watchdog", True)

    def test_partial_write_restores_both_modules_before_reopening(self):
        pressure = self.root / "residency_requests.py"
        pressure.write_bytes(b"pressure original")
        before = {self.file: b"original", pressure: b"pressure original"}
        after = {self.file: b"candidate", pressure: b"pressure candidate"}

        def fail_pressure_write(path, content):
            if path == pressure and content == after[path]:
                self.assertEqual(self.file.read_bytes(), after[self.file])
                raise OSError("residency write failed")
            path.write_bytes(content)

        self.awac.installed.atomic = fail_pressure_write
        with self.assertRaisesRegex(OSError, "residency write failed"):
            self.switch(self.awac, before, after, "old", "new", {})
        self.assertEqual({path: path.read_bytes() for path in before}, before)
        for path, content in before.items():
            backup = self.root / "rollback" / (path.name + ".before-conflict-diagnostics")
            self.assertEqual(backup.read_bytes(), content)
        self.assertEqual(self.calls, [("old", b"original")])
        self.awac.installed.task_set.assert_called_once_with("watchdog", True)

    def test_combined_rollback_preserves_the_released_modules(self):
        pressure = self.root / "residency_requests.py"
        released = {self.file: b"candidate", pressure: b"pressure candidate"}
        original = {self.file: b"original", pressure: b"pressure original"}
        for path, content in released.items():
            path.write_bytes(content)
        self.switch(self.awac, released, original, "new", "old", {}, rollback=True)
        self.assertEqual({path: path.read_bytes() for path in original}, original)
        for path, content in released.items():
            backup = self.root / "rollback" / (path.name + ".before-conflict-diagnostics-rollback")
            self.assertEqual(backup.read_bytes(), content)
        self.assertEqual(self.calls, [("old", b"original")])

    def test_launcher_refuses_a_projected_module_with_the_old_pin(self):
        launcher = self.root / "Start-AWACController.ps1"
        module = self.root / "state/native-residency/code/residency_requests.py"
        digest = self.release["digest"]
        validate = self.release["verify_native_launcher_pins"]

        def bootstrap(source):
            return f"$code = @'\nnative_pins = {{'residency_requests': '{digest(source)}'}}\n'@\n".encode()

        candidate = b"pressure candidate"
        with self.assertRaisesRegex(RuntimeError, "pin mismatch for residency_requests.py"):
            validate(self.root, {launcher: bootstrap(b"pressure original"), module: candidate})
        self.assertEqual(validate(self.root, {launcher: bootstrap(candidate), module: candidate}), 1)


if __name__ == "__main__":
    unittest.main()
