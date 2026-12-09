"""Regression checks for the reviewed AWAC recovery module."""

import ast
from contextlib import closing
import json
from pathlib import Path
import sqlite3
import sys
from tempfile import TemporaryDirectory
from threading import Event
from types import SimpleNamespace
import unittest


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
