"""Verify display attribution and the acquisition boundary using reviewed source.

Name: test_awac_desktop_acquisition.py
Component: OpenCode Acceptance
Maintainer: HomeLab
Execution: Acceptance test
Trigger: OpenCode verification suite
Dependencies: Python and the OpenCode workspace
Permissions: Local evaluator account
Inputs: AWAC desktop acquisition fixtures and the implementation under test
Outputs: AWAC desktop acquisition assertions and test result
Logging: Test runner output and errors
ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
SideEffects: Runs the test cases and any fixture setup and teardown.
Recovery: Reset the affected fixture and repeat the failing case.
"""

import ast
import ntpath
from pathlib import Path
import re
import sys
import time
from types import SimpleNamespace
import unittest


source = Path(sys.argv.pop(1)).read_bytes()
names = {'known_desktop_gpu_rows', 'training_idle_with_progress'}
functions = [node for node in ast.parse(source).body
             if isinstance(node, ast.FunctionDef) and node.name in names]
scope = {'ntpath': ntpath, 're': re, 'time': time}
exec(compile(ast.Module(body=functions, type_ignores=[]), '<AWAC>', 'exec'), scope)
idle_check = scope['training_idle_with_progress']
known_rows = scope.get('known_desktop_gpu_rows')


class AcquisitionTest(unittest.TestCase):
    codex = (r'C:\Program Files\WindowsApps\OpenAI.Codex_26.1201.5006.0_x64__2p2nqsd0c76g0'
             r'\app\ChatGPT.exe')

    def row(self, **updates):
        return dict({'pid': 101, 'engine': '3d', 'percent': 4.0, 'image': self.codex,
                     'name': 'ChatGPT.exe', 'sid': ''}, **updates)

    def accepted(self, rows):
        self.assertIsNotNone(known_rows, 'Desktop activity must be attributed before acquisition.')
        return known_rows(rows, r'C:\Windows', r'C:\Program Files')

    def test_desktop_activity_has_verifiable_sources(self):
        self.assertTrue(self.accepted([
            self.row(),
            self.row(name='dwm.exe', image=r'C:\Windows\System32\dwm.exe'),
            self.row(name='csrss.exe', image='', sid='S-1-5-18', percent=0.4),
            self.row(pid=4, name='System', image='', engine='copy', percent=0.3),
            self.row(name='windhawk.exe', image=r'C:\Program Files\Windhawk\windhawk.exe', percent=0.08),
        ]))

    def test_unknown_or_unattributed_activity_cannot_pass(self):
        for row in (
            self.row(name='llama-server.exe', image=r'C:\Program Files\AWAC\llama-server.exe'),
            self.row(image=r'C:\Users\fixture\ChatGPT.exe'),
            self.row(name='csrss.exe', image='', sid=''),
            self.row(name='windhawk.exe', image=r'C:\Program Files\Windhawk\windhawk.exe', percent=0.2),
            self.row(engine='compute'),
            self.row(percent=21),
        ):
            with self.subTest(row=row):
                self.assertFalse(self.accepted([row]))
        self.assertFalse(self.accepted([]))

    def test_nonzero_acquisition_requires_attribution_and_before_after_drain(self):
        sys.modules['adapters'] = SimpleNamespace(GpuEvidence=SimpleNamespace(idle=lambda *args: False))
        self.addCleanup(sys.modules.pop, 'adapters')
        checks = []
        adapter = SimpleNamespace(paused=lambda: checks.append('drain') or True)
        evidence = SimpleNamespace(uuid='GPU-pinned', max_used_mib=4096, boundaries=[adapter.paused],
                                   resident=lambda: [], gpu=SimpleNamespace(query=lambda _: raw))

        def check(attributed):
            return idle_check(evidence, {'producer': adapter}, clock=lambda: next(clock),
                              sleep=lambda _: None, log=lambda _: None, window=17,
                              display_acquire=lambda: attributed)

        raw = 'GPU-pinned,1270,12,WDDM,Enabled'
        clock = iter(range(30))
        self.assertTrue(check(True))
        self.assertEqual(checks, ['drain', 'drain'])
        clock = iter(range(30))
        self.assertFalse(check(False))
        for raw in ('GPU-pinned,1537,12,WDDM,Enabled', 'GPU-pinned,1270,21,WDDM,Enabled',
                    'GPU-pinned,1270,12,WDDM,Disabled', 'GPU-other,1270,12,WDDM,Enabled'):
            clock = iter(range(30))
            self.assertFalse(check(True))


if __name__ == '__main__':
    unittest.main()
