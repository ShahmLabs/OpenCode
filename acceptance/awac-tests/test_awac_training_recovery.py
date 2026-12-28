"""Regression checks for the reviewed AWAC recovery module.

Name: test_awac_training_recovery.py
Component: OpenCode Acceptance
Maintainer: HomeLab
Execution: Acceptance test
Trigger: OpenCode verification suite
Dependencies: Python and the OpenCode workspace
Permissions: Local evaluator account
Inputs: AWAC training recovery fixtures and the implementation under test
Outputs: AWAC training recovery assertions and test result
Logging: Test runner output and errors
ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
SideEffects: Runs the test cases and any fixture setup and teardown.
Recovery: Reset the affected fixture and repeat the failing case.
"""

import ast
from contextlib import closing, contextmanager
import json
from pathlib import Path
import sqlite3
import subprocess
import sys
from tempfile import TemporaryDirectory
from threading import Event
from types import SimpleNamespace
import unittest
from unittest.mock import Mock


SOURCE = Path(sys.argv.pop(1)).resolve()
sys.path.insert(0, str(SOURCE))
from runtime_recovery_r9 import Recovery, RecoveryBlocked, RetryLater, settled


class TrainingRecoveryTest(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.state = Path(directory.name)
        self.owner = 'S-1-5-21-1-2-3-1001'
        self.lease = (1, self.owner, 'a' * 64)
        self.coordination = {'mode': 'training', 'target': None,
                             'registry': ['hevc'], 'snapshots': {'hevc': True}}
        (self.state / 'backend-transaction.json').write_text('{"phase":"Deployed"}', encoding='utf-8')
        self.execute('controller', 'CREATE TABLE coordination(id, data)')
        self.execute('controller', 'INSERT INTO coordination VALUES (1, ?)', (json.dumps(self.coordination),))
        self.execute('controller', 'CREATE TABLE ownership(id, owner, digest)')
        self.execute('controller', 'INSERT INTO ownership VALUES (?, ?, ?)', self.lease)
        self.execute('controller', 'CREATE TABLE lease_intent(id, action)')
        for name in ('photoprism', 'hevc', 'whisper'):
            self.execute(name, 'CREATE TABLE tickets(id)')
            self.execute(name, 'CREATE TABLE gate(id, closed)')
            self.execute(name, 'INSERT INTO gate VALUES (1, 1)')

    def execute(self, name, sql, args=()):
        with closing(sqlite3.connect(self.state / f'{name}.db')) as db, db:
            return db.execute(sql, args).fetchall()

    def test_docker_probe_recovers_training_without_releasing_lease(self):
        class DockerReadUnavailable(Exception):
            pass

        healthy = Event()
        healthy.set()
        clock = 0
        recovery = Recovery(healthy, clock=lambda: clock, log=lambda _: None)
        recovery.begin('Docker read unavailable')
        clock = recovery.next
        topology_live = False
        actions = []

        def check():
            self.assertEqual(settled(self.state, trainers=(self.owner,)), 'training')
            if not topology_live:
                raise DockerReadUnavailable()

        def verify():
            return settled(self.state, trainers=(self.owner,)) == 'training'

        def step():
            return recovery.step(check=check, drain=lambda: actions.append('drain'),
                                 reauthorize=lambda: actions.append('startup'), verify=verify,
                                 transient=(DockerReadUnavailable,))

        self.assertFalse(step())
        self.assertFalse(healthy.is_set())
        self.assertEqual(actions, [])
        topology_live = True
        clock = recovery.next
        self.assertTrue(step())
        self.assertTrue(healthy.is_set())
        self.assertEqual(actions, ['drain', 'startup'])
        self.assertEqual(self.execute('controller', 'SELECT * FROM ownership'), [self.lease])

    def test_training_is_opt_in_and_owner_must_be_recognized(self):
        with self.assertRaises(RecoveryBlocked):
            settled(self.state)
        with self.assertRaises(RecoveryBlocked):
            settled(self.state, trainers=('another-sid',))

    def test_training_intent_cannot_recover_as_settled(self):
        self.execute('controller', "INSERT INTO lease_intent VALUES (1, 'release')")
        with self.assertRaises(RecoveryBlocked):
            settled(self.state, trainers=(self.owner,))

    def test_open_producer_gate_cannot_recover_as_training(self):
        self.execute('hevc', 'UPDATE gate SET closed = 0')
        with self.assertRaises(RecoveryBlocked):
            settled(self.state, trainers=(self.owner,))

    def test_live_producer_ticket_keeps_recovery_fenced(self):
        self.execute('whisper', 'INSERT INTO tickets VALUES (1)')
        with self.assertRaises(RetryLater):
            settled(self.state, trainers=(self.owner,))

    def test_rejected_acquisition_rolls_back_only_untouched_workloads(self):
        host = ast.parse((SOURCE / 'production_host_acceptance.py').read_bytes())
        candidates = [node for node in host.body if isinstance(node, ast.FunctionDef)
                      and node.name == 'abort_unapplied_acquisition']
        self.assertEqual(len(candidates), 1, 'No rollback before Training')
        scope = {}
        exec(compile(ast.Module(body=candidates, type_ignores=[]), '<AWAC rollback>', 'exec'), scope)
        abort = scope['abort_unapplied_acquisition']
        initial = {'mode': 'maintenance', 'target': 'training', 'snapshots': {'kuma': False, 'hevc': False}}
        self.execute('controller', 'DELETE FROM ownership')
        self.execute('controller', "INSERT INTO lease_intent VALUES (1, 'acquire')")
        self.execute('controller', 'UPDATE coordination SET data=? WHERE id=1', (json.dumps(initial),))
        with closing(sqlite3.connect(self.state / 'controller.db')) as db:
            @contextmanager
            def transaction():
                with db:
                    yield

            def status():
                return json.loads(db.execute('SELECT data FROM coordination WHERE id=1').fetchone()[0])

            current = {'maintenance_paused': True, 'hevc_closed': True}
            adapters = {'kuma': SimpleNamespace(paused=lambda: current['maintenance_paused']),
                        'hevc': SimpleNamespace(snapshot=lambda: current['hevc_closed'])}
            coordinator = SimpleNamespace(
                c=SimpleNamespace(transaction=transaction, status=status, required=lambda mode: ('kuma',),
                                  training={'hevc'}, adapters=adapters,
                                  save=lambda s: db.execute('UPDATE coordination SET data=? WHERE id=1', (json.dumps(s),))),
                _intent=lambda: db.execute('SELECT action FROM lease_intent WHERE id=1').fetchone()[0],
                _lease=lambda: db.execute('SELECT * FROM ownership').fetchone(),
            )
            coordinator.c.db = db
            self.assertFalse(abort(coordinator))
            self.assertEqual(status(), initial)
            current.update(hevc_closed=False, maintenance_paused=False)
            self.assertFalse(abort(coordinator))
            self.assertEqual(status(), initial)
            current['maintenance_paused'] = True
            with db:
                db.execute('INSERT INTO ownership VALUES (?, ?, ?)', self.lease)
            self.assertFalse(abort(coordinator))
            self.assertEqual(status(), initial)
            with db:
                db.execute('DELETE FROM ownership')
            self.assertTrue(abort(coordinator))
            self.assertEqual(status(), {**initial, 'target': None, 'snapshots': {'kuma': False}})
            self.assertEqual(db.execute('SELECT * FROM lease_intent').fetchall(), [])

    def test_rtx_fallback_retries_only_a_device_probe_timeout(self):
        source = SOURCE / 'native-residency/code/native_runner.py'
        runner = next(node for node in ast.parse(source.read_bytes()).body
                      if isinstance(node, ast.ClassDef) and node.name == 'NativeRunner')
        methods = [node for node in runner.body if isinstance(node, ast.FunctionDef)
                   and node.name == '_discover_device']
        self.assertEqual(len(methods), 1, 'RTX fallback device discovery has no bounded retry')
        run = Mock()
        select = Mock(return_value='CUDA0')
        scope = {'subprocess': SimpleNamespace(run=run, TimeoutExpired=subprocess.TimeoutExpired),
                 'select_native_device': select}
        exec(compile(ast.Module(body=methods, type_ignores=[]), '<native device probe>', 'exec'), scope)
        probe = scope['_discover_device']
        instance = SimpleNamespace(executable=Path('runtime/llama-server.exe'))
        timeout = subprocess.TimeoutExpired(['llama-server.exe', '--list-devices'], 15)
        ready = SimpleNamespace(stdout='CUDA listing', stderr='')
        run.side_effect = [timeout, ready]
        self.assertEqual(probe(instance, 'rtx-4b', {}), 'CUDA0')
        self.assertEqual(run.call_count, 2)
        self.assertEqual(run.call_args_list[0], run.call_args_list[1])
        select.assert_called_once_with('rtx-4b', 'CUDA listing\n')
        for backend, failure, expected_calls in (
                ('rtx-4b', timeout, 2),
                ('intel-4b', timeout, 1),
                ('rtx-27b', timeout, 1),
                ('rtx-4b', subprocess.CalledProcessError(1, ['llama-server.exe']), 1)):
            with self.subTest(backend=backend, failure=type(failure)):
                run.reset_mock()
                run.side_effect = failure
                with self.assertRaises(type(failure)):
                    probe(instance, backend, {})
                self.assertEqual(run.call_count, expected_calls)

    def test_training_readback_requires_both_gateways_to_remain_drained(self):
        # Evaluate the actual callback without importing the Windows controller.
        host = ast.parse((SOURCE / 'production_host_acceptance.py').read_bytes())
        callback, = (node for node in ast.walk(host) if isinstance(node, ast.FunctionDef)
                     and node.name == 'verify' and 'settled(state' in ast.unparse(node))
        drained = {'admitting': False, 'active': 0, 'drained': True}
        public, native = drained.copy(), drained.copy()
        pending = False
        bridge = SimpleNamespace(ready=True, r=SimpleNamespace(fault=False),
                                 client=SimpleNamespace(command=lambda _: public))
        relay = SimpleNamespace(renewal=SimpleNamespace(fault=False,
                                client=SimpleNamespace(command=lambda _: native)))
        scope = dict(state=self.state, settled=settled, config={'trainers': [self.owner]},
                     b=bridge, native=relay, reservation=SimpleNamespace(active=lambda: False),
                     gate=SimpleNamespace(pending_update=lambda: pending))
        exec(compile(ast.Module(body=[callback], type_ignores=[]), '<AWAC readback>', 'exec'), scope)
        verify = scope['verify']
        self.assertTrue(verify())
        public['admitting'] = True
        self.assertFalse(verify())
        public.update(drained)
        native['active'] = 1
        self.assertFalse(verify())
        native.update(drained)
        pending = True
        self.assertFalse(verify())


if __name__ == '__main__':
    unittest.main()
