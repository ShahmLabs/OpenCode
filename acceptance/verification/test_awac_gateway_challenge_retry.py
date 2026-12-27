"""Verify renewal against a real local gateway control and injected transport timeouts.

Name: test_awac_gateway_challenge_retry.py
Component: OpenCode Acceptance
Maintainer: HomeLab
Execution: Acceptance test
Trigger: OpenCode verification suite
Dependencies: Python and the OpenCode workspace
Permissions: Local evaluator account
Inputs: AWAC gateway challenge retry fixtures and the implementation under test
Outputs: AWAC gateway challenge retry assertions and test result
Logging: Test runner output and errors
ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
SideEffects: Runs the test cases and any fixture setup and teardown.
Recovery: Reset the affected fixture and repeat the failing case.
"""

import importlib.util
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch


SOURCE = Path(sys.argv.pop(1)).resolve()
INSTALL = Path(sys.argv.pop(1)).resolve()
sys.path.insert(0, str(INSTALL))
from gateway_control import Control


spec = importlib.util.spec_from_file_location("reviewed_renewal", SOURCE)
renewal = importlib.util.module_from_spec(spec)
spec.loader.exec_module(renewal)


class ChallengeRetry(unittest.TestCase):
    def setUp(self):
        self.now = 100.0
        self.control = Control(bytes(range(32)), clock=lambda: self.now)
        self.client = renewal.Client(("127.0.0.1", 10000), self.control.key)
        self.policy = True
        self.requests = []
        self.failures = []

        def transport(method, path, body=None, message=None, **kwargs):
            self.requests.append((method, message and message["action"], kwargs.get("deadline")))
            if self.failures and method == self.failures[0][0]:
                _, seconds, error = self.failures.pop(0)
                self.now += seconds
                if error:
                    raise error
            if method == "GET":
                return self.control.challenge()
            packet = json.loads(body)
            return self.control.execute(packet["message"], packet["signature"])

        self.client.call = transport
        self.renewer = renewal.Renewal(self.client, lambda: self.policy)
        self.clock = patch("time.monotonic", side_effect=lambda: self.now)
        self.clock.start()
        self.addCleanup(self.clock.stop)

    def active(self):
        self.assertTrue(self.renewer.enable())
        self.now += 2
        self.requests.clear()

    def test_one_challenge_timeout_recovers_within_prior_lease(self):
        self.active()
        self.failures = [("GET", 3, TimeoutError("challenge timeout"))]
        self.assertTrue(self.renewer.tick())
        self.assertFalse(self.renewer.fault)
        self.assertEqual(self.requests, [("GET", None, None), ("GET", None, 108.0),
                                         ("POST", "open", 108.0)])
        self.assertTrue(self.control.permits())

    def test_no_retry_after_prior_lease_deadline(self):
        self.active()
        self.failures = [("GET", 7, TimeoutError("past lease deadline"))]
        self.assertFalse(self.renewer.tick())
        self.assertTrue(self.renewer.fault)
        self.assertEqual(self.requests, [("GET", None, None), ("GET", None, None),
                                         ("POST", "close", None)])
        self.assertFalse(self.control.permits())

    def test_post_timeout_does_not_retry_open(self):
        self.active()
        self.failures = [("POST", 1, TimeoutError("ambiguous signed command"))]
        self.assertFalse(self.renewer.tick())
        self.assertEqual([action for _, action, _ in self.requests if action], ["open", "close"])
        self.assertFalse(self.control.permits())

    def test_second_challenge_timeout_fails_closed(self):
        self.active()
        self.failures = [("GET", 3, TimeoutError("first timeout")),
                         ("GET", 2, TimeoutError("second timeout"))]
        self.assertFalse(self.renewer.tick())
        self.assertTrue(self.renewer.fault)
        self.assertEqual(self.requests, [("GET", None, None), ("GET", None, 108.0),
                                         ("GET", None, None), ("POST", "close", None)])
        self.assertFalse(self.control.permits())

    def test_expired_retry_budget_never_dials_gateway(self):
        with patch.object(renewal.http.client, "HTTPConnection") as connection:
            with self.assertRaises(TimeoutError):
                renewal.Client.call(self.client, "GET", "/challenge", deadline=self.now)
        connection.assert_not_called()

    def test_rejected_authentication_does_not_retry(self):
        self.active()
        self.failures = [("POST", 0, PermissionError("signature rejected"))]
        self.assertFalse(self.renewer.tick())
        self.assertEqual([action for _, action, _ in self.requests if action], ["open", "close"])
        self.assertFalse(self.control.permits())

    def test_initial_authorization_has_no_retry(self):
        self.failures = [("GET", 3, TimeoutError("before opening"))]
        self.assertFalse(self.renewer.enable())
        self.assertEqual([action for _, action, _ in self.requests if action], ["close"])
        self.assertFalse(self.control.permits())

    def test_policy_revoked_during_timeout_does_not_reopen(self):
        self.active()
        check = self.renewer.policy
        self.renewer.policy = lambda: check() and self.now < 104
        self.failures = [("GET", 3, TimeoutError("policy revoked meanwhile"))]
        self.assertFalse(self.renewer.tick())
        self.assertEqual([action for _, action, _ in self.requests if action], ["close"])
        self.assertFalse(self.control.permits())


if __name__ == "__main__":
    unittest.main()
