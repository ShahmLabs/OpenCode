"""Verify the diagnostic patch against the current installed source without altering it.

Name: test_awac_conflict_diagnostics.py
Component: OpenCode Acceptance
Maintainer: HomeLab
Execution: Acceptance test
Trigger: OpenCode verification suite
Dependencies: Python and the OpenCode workspace
Permissions: Local evaluator account
Inputs: AWAC conflict diagnostics fixtures and the implementation under test
Outputs: AWAC conflict diagnostics assertions and test result
Logging: Test runner output and errors
ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
SideEffects: Runs the test cases and any fixture setup and teardown.
Recovery: Reset the affected fixture and repeat the failing case.
"""

import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
import threading
import unittest


INSTALL = Path("C:/Program Files/HomeLab/AWAC/Controller")
PATCH = Path(__file__).resolve().parent.parent / "awac-gateway-conflict-diagnostics.patch"
SOURCES = ("gateway_control.py", "renewal.py")


class ConflictDiagnostics(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        scratch = TemporaryDirectory()
        cls.addClassCleanup(scratch.cleanup)
        directory = Path(scratch.name)
        for name in SOURCES:
            (directory / name).write_bytes((INSTALL / name).read_bytes().replace(b"\r\n", b"\n"))
        apply = ["git", "-c", "core.autocrlf=false", "apply"]
        subprocess.run([*apply, "--check", str(PATCH)], cwd=directory, check=True)
        subprocess.run([*apply, str(PATCH)], cwd=directory, check=True)
        cls.addClassCleanup(sys.path.remove, str(INSTALL))
        cls.addClassCleanup(sys.path.remove, str(directory))
        sys.path[:0] = [str(directory), str(INSTALL)]
        from control_http import ControlServer
        from gateway_control import Control
        from renewal import Client, Renewal

        cls.ControlServer, cls.Control = ControlServer, Control
        cls.Client, cls.Renewal = Client, Renewal
        # Reversal must reproduce the original projected files.
        subprocess.run([*apply, "--reverse", str(PATCH)], cwd=directory, check=True)
        for name in SOURCES:
            if (directory / name).read_bytes() != (INSTALL / name).read_bytes().replace(b"\r\n", b"\n"):
                raise AssertionError(f"Reverse projection changed {name}")

    def test_signed_open_conflicts_keep_old_work_draining(self):
        for closed in (False, True):
            with self.subTest(explicit_close=closed):
                now = 100.0
                key = bytes(range(32))
                control = self.Control(key, clock=lambda: now)
                server = self.ControlServer(control)
                thread = threading.Thread(target=server.serve_forever, daemon=True)
                thread.start()
                try:
                    client = self.Client(server.server_address, key)
                    renewer = self.Renewal(client, lambda: True)
                    self.assertTrue(renewer.enable())
                    with control.gate.request():
                        if closed:
                            self.assertEqual(client.command("close", 0)["active"], 1)
                        else:
                            now += 9
                        with self.assertLogs(level="WARNING") as diagnostics:
                            self.assertFalse(renewer.tick())
                        self.assertTrue(renewer.fault)
                        self.assertFalse(control.permits())
                        status = client.command("status")
                        self.assertEqual(status, {"admitting": False, "active": 1, "drained": False})
                    self.assertTrue(client.command("status")["drained"])
                    log = "\n".join(diagnostics.output)
                    self.assertIn(f"gate_closed={closed}", log)
                    self.assertIn("lease_remaining_ms=0" if closed else "lease_remaining_ms=-1000", log)
                    self.assertIn("active=1", log)
                    self.assertIn("method=POST action=open status=409", log)
                    self.assertIn("prior_lease_remaining_ms=", log)
                    self.assertNotIn(key.hex(), log)
                    self.assertNotIn(control.epoch, log)
                finally:
                    server.shutdown()
                    server.server_close()
                    thread.join()


if __name__ == "__main__":
    unittest.main()
