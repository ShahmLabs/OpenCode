"""Exercise AWAC's real residency queue with synthetic pressure and handoffs."""

import sys
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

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

    def sample(self, at, *, pressured=False, reserve=1024, busy=False, ram=938):
        return self.requests.observe_pressure(
            ram if pressured else 6000, 1143 if pressured else 10240,
            large_alive=pressured, large_busy=busy, now=at,
            resident_vram=(16000 if pressured else 7000) * MIB, reserve=reserve,
        )

    def test_stream_and_tool_gap_reset_idle_pressure_timer(self):
        from native_endpoint import NativeChatEndpoints, NativeEndpoint
        from residency_control import MODEL_27B, ResidencyControl

        control = ResidencyControl(bytes(32))
        control.backend = Mock(return_value='rtx-27b')
        endpoints = NativeChatEndpoints(control, {'rtx-27b': NativeEndpoint(1, 'a' * 64, 131072)},
                                        large_requested=lambda: True)
        with patch('native_endpoint.time.monotonic', return_value=310):
            with endpoints.route(MODEL_27B):
                for at in range(0, 311, 10):
                    self.assertIsNone(self.sample(at, pressured=True, busy=endpoints.large_busy(at)))
        for at in range(320, 670, 10):
            self.assertIsNone(self.sample(at, pressured=True, busy=endpoints.large_busy(at)))
        self.sample(670, pressured=True, busy=endpoints.large_busy(670)).result(timeout=2)
        self.assertEqual(self.handoffs, ['large', 'normal'])

    def test_critical_pressure_still_releases_busy_model(self):
        for at in range(0, 300, 10):
            self.assertIsNone(self.sample(at, pressured=True, busy=True, ram=400))
        self.sample(300, pressured=True, busy=True, ram=400).result(timeout=2)
        self.assertTrue(self.requests.status()['pressure_hold'])

    def test_failed_pressure_handoff_does_not_immediately_restage_rtx(self):
        def fail(profile, progress):
            progress('load:rtx-4b')
            raise RuntimeError('Windows signaled low physical memory')

        self.requests.handoff = fail
        with patch('residency_requests.time.monotonic', return_value=300) as clock:
            with self.assertRaisesRegex(RuntimeError, 'low physical memory'):
                self.pause_for_pressure()
            recover = Mock(return_value={'profile': 'normal'})
            clock.return_value = 389
            self.assertIsNone(self.requests.watch(lambda _: True, recover))
            clock.return_value = 390
            self.requests.watch(lambda _: True, recover).result(timeout=2)
            self.assertEqual(self.requests.status()['state'], 'unloaded')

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
