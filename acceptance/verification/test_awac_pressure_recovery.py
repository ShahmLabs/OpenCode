"""Exercise AWAC's real residency queue with synthetic pressure and handoffs.

Name: test_awac_pressure_recovery.py
Component: OpenCode Acceptance
Maintainer: HomeLab
Execution: Acceptance test
Trigger: OpenCode verification suite
Dependencies: Python and the OpenCode workspace
Permissions: Local evaluator account
Inputs: AWAC pressure recovery fixtures and the implementation under test
Outputs: AWAC pressure recovery assertions and test result
Logging: Test runner output and errors
ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
SideEffects: Runs the test cases and any fixture setup and teardown.
Recovery: Reset the affected fixture and repeat the failing case.
"""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(sys.argv.pop(1)).resolve()))
from residency_requests import LargeLoadRolledBack, ResidencyRequests


MIB = 1024 ** 2


class PressureRecoveryTest(unittest.TestCase):
    def setUp(self):
        self.handoffs = []
        self.next_large_error = None
        self.requests = ResidencyRequests(self.handoff, lambda: True, configure_context=lambda context: context)
        self.addCleanup(self.requests.close)
        self.requests.request(True, 131072).result(timeout=2)

    def handoff(self, profile, progress):
        self.handoffs.append(profile)
        if profile == 'large' and self.next_large_error is not None:
            error, self.next_large_error = self.next_large_error, None
            raise error
        return {'profile': profile}

    def sample(self, at, *, pressured=False, reserve=1024):
        return self.requests.observe_pressure(
            1200 if pressured else 6000, 2048 if pressured else 10240,
            large_alive=pressured, now=at,
            resident_vram=(16000 if pressured else 7000) * MIB, reserve=reserve,
        )

    def pause_for_pressure(self):
        for at in range(0, 300, 10):
            self.assertIsNone(self.sample(at, pressured=True))
        self.sample(300, pressured=True).result(timeout=2)
        self.assertEqual(self.requests.status()['state'], 'unloaded')
        self.assertTrue(self.requests.status()['pressure_hold'])

    def fail_automatic_load(self, error=None):
        self.pause_for_pressure()
        self.next_large_error = error or LargeLoadRolledBack('27B load failed; RTX 4B restored')
        for at in range(310, 400, 10):
            self.assertIsNone(self.sample(at))
        with self.assertRaises(type(self.next_large_error)):
            self.sample(400).result(timeout=2)

    def test_automatic_retry_preserves_hold_and_context_after_verified_rollback(self):
        self.fail_automatic_load()
        status = self.requests.status()
        self.assertEqual(status['state'], 'unloaded')
        self.assertTrue(status.get('pressure_hold'))
        self.assertEqual(status['context'], 131072)
        for at in range(410, 510, 10):
            self.assertIsNone(self.sample(at, reserve=1280))
        for at in range(510, 600, 10):
            self.assertIsNone(self.sample(at))
        self.sample(600).result(timeout=2)
        self.assertEqual(self.handoffs, ['large', 'normal', 'large', 'large'])
        self.assertEqual(self.requests.status()['context'], 131072)
        self.assertNotIn('pressure_hold', self.requests.status())

    def test_manual_unload_cancels_automatic_retry(self):
        self.fail_automatic_load()
        self.requests.request(False)
        for at in range(410, 520, 10):
            self.assertIsNone(self.sample(at))
        self.assertEqual(self.handoffs, ['large', 'normal', 'large'])
        self.assertNotIn('pressure_hold', self.requests.status())

    def test_failed_manual_load_does_not_create_a_pressure_hold(self):
        self.requests.request(False).result(timeout=2)
        self.next_large_error = LargeLoadRolledBack('27B load failed; RTX 4B restored')
        with self.assertRaises(LargeLoadRolledBack):
            self.requests.request(True, 131072).result(timeout=2)
        self.assertNotIn('pressure_hold', self.requests.status())

    def test_unverified_rollback_does_not_enable_an_automatic_retry(self):
        self.fail_automatic_load(RuntimeError('RTX 4B restoration unverified'))
        for at in range(410, 520, 10):
            self.assertIsNone(self.sample(at))
        self.assertEqual(self.requests.status()['state'], 'failed')
        self.assertNotIn('pressure_hold', self.requests.status())
        self.assertEqual(self.handoffs, ['large', 'normal', 'large'])


if __name__ == '__main__':
    unittest.main()
