"""Exact repair wire/controller tests; ordinary user, injected admin seam only."""
import base64
import copy
import importlib.machinery
import importlib.util
import json
from pathlib import Path
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]


def load(name, path):
    loader = importlib.machinery.SourceFileLoader(name, str(path))
    spec = importlib.util.spec_from_loader(name, loader)
    assert spec is not None
    module = importlib.util.module_from_spec(spec)
    loader.exec_module(module)
    return module


gui = load('repair_gui', ROOT / 'desktop/gui.py')
admin = load('repair_admin', ROOT / 'desktop/admin')
ACK = 'I_ACKNOWLEDGE_REPAIR_ON_ORIGINAL_HOST_PRESERVING_EXISTING_DATA_AND_IDENTITIES'
PIN = 'sha256/' + base64.b64encode(bytes(32)).decode()
PREVIEW = dict(operation='repair', releaseId='0.1.14-1111111111111111',
               installedReleaseId='0.1.14-ae087c077ef8d0b8', bindAddress='192.168.50.10',
               interfaceName='lan0', allowedSubnet='192.168.50.0/24', gateway='192.168.50.1',
               port=8443, serverName='Little Game Hub', missingPrerequisites=[],
               repair=dict(sourceRevision='d436cbf3137cc786ca12f1aa7be68136ba9c7dd1',
                           hostFingerprint='a' * 64, inputFingerprint='b' * 64,
                           certificatePin=PIN, applicationService='inactive', databaseService='active'))
READY = ('Database service: active\nApplication service: active\nHTTPS readiness: yes\n'
         'Address: 192.168.50.10\nPort: 8443\nCertificate PIN: ' + PIN + '\n')


def reply(op, output='', **extra):
    return dict(ok=True, operation=op, output=output, **extra)


class RepairWireTests(unittest.TestCase):
    def validators(self):
        return ((gui.validate_preview, gui.HostError), (admin.validate_preview, admin.Refusal))

    def test_exact_repair_preview_and_detached_gui_copy(self):
        for validate, _ in self.validators():
            self.assertEqual(validate(copy.deepcopy(PREVIEW)), PREVIEW)
        source = copy.deepcopy(PREVIEW)
        actual = gui.validate_preview(source)
        source['repair']['hostFingerprint'] = 'c' * 64
        self.assertEqual(actual, PREVIEW)

    def test_every_nested_field_required_extra_keys_refused_and_strict_values(self):
        bad = []
        for field in PREVIEW['repair']:
            value = copy.deepcopy(PREVIEW)
            del value['repair'][field]
            bad.append(value)
        value = copy.deepcopy(PREVIEW)
        value['repair']['extra'] = 'x'
        bad.append(value)
        for field, values in {
            'sourceRevision': ['e' * 40, None, 1],
            'hostFingerprint': ['A' * 64, 'a' * 63, 1, None],
            'inputFingerprint': ['B' * 64, 'b' * 65, False, []],
            'certificatePin': ['sha256/' + 'A' * 44, 'sha256/' + 'A' * 42 + 'B=', PIN + '\n', None],
            'applicationService': ['unknown', 'indeterminate', '', True, []],
            'databaseService': ['unknown', 'stopped', 'ACTIVE', None, {}],
        }.items():
            for replacement in values:
                value = copy.deepcopy(PREVIEW)
                value['repair'][field] = replacement
                bad.append(value)
        for changes in ({'repair': []}, {'installedReleaseId': '0.1.14-2222222222222222'},
                        {'missingPrerequisites': ['jq']}, {'releaseId': 'v2'}, {'port': True}):
            bad.append(dict(PREVIEW, **changes))
        for validate, error in self.validators():
            for value in bad:
                with self.subTest(validator=validate.__module__, value=value), self.assertRaises(error):
                    validate(value)

    def test_all_declared_service_states_allowed(self):
        for validate, _ in self.validators():
            for state in ('inactive', 'active', 'activating', 'deactivating', 'failed', 'reloading'):
                value = copy.deepcopy(PREVIEW)
                value['repair'].update(applicationService=state, databaseService=state)
                self.assertEqual(validate(value), value)

    def test_repair_payload_exact_and_no_setup_or_provisioning_bypass(self):
        request = dict(expectedPreview=PREVIEW, acknowledgement=ACK)
        self.assertEqual(gui.validate_payload('repair', request), request)
        admin.validate_request('repair', request)
        bad = [{}, {'expectedPreview': PREVIEW}, dict(request, acknowledgement=True),
               dict(request, acknowledgement=ACK + ' '), dict(request, allowPrerequisites=False),
               dict(request, path='/bad'), dict(request, expectedPreview=dict(PREVIEW, operation='update'))]
        for payload in bad:
            with self.subTest(payload=payload), self.assertRaises(gui.HostError):
                gui.validate_payload('repair', payload)
            with self.subTest(payload=payload), self.assertRaises(admin.Refusal):
                admin.validate_request('repair', payload)
        for allow in (False, True):
            request = dict(expectedPreview=PREVIEW, allowPrerequisites=allow)
            with self.assertRaises(gui.HostError):
                gui.validate_payload('setup', request)
            with self.assertRaises(admin.Refusal):
                admin.validate_request('setup', request)

    def test_repair_nested_key_forbidden_on_normal_preview(self):
        normal = dict(PREVIEW, operation='update')
        for validate, error in self.validators():
            with self.assertRaises(error):
                validate(normal)


class Fake:
    def __init__(self):
        self.calls = []
        self.fail_status = False
        self.fail_repair = False
        self.output = READY

    def run(self, op, payload):
        self.calls.append((op, copy.deepcopy(payload)))
        if op == 'preview':
            return reply(op, preview=copy.deepcopy(PREVIEW))
        if op == 'repair' and self.fail_repair:
            raise gui.HostError('repair refused', details='Unsafe snapshot. pair_TEST_SECRET')
        if op == 'status':
            if self.fail_status:
                raise gui.HostError('readback failed')
            return reply(op, self.output)
        if op == 'repair':
            status = (dict(ok=False, operation='status', output='', error='readback failed')
                      if self.fail_status else reply('status', self.output))
            return reply(op, status=status)
        return reply(op)


class RepairControllerTests(unittest.TestCase):
    def setUp(self):
        self.backend = Fake()
        self.work, self.ui = [], []
        self.c = gui.Controller(self.backend, self.ui.append, lambda: None, launch=self.work.append)

    def finish(self):
        self.work.pop(0)()
        self.ui.pop(0)()

    def preview(self):
        self.assertTrue(self.c.request('preview'))
        self.finish()
        self.assertEqual(self.c.preview, PREVIEW)

    def test_repair_preview_never_calls_old_status_or_enables_controls_even_after_installed(self):
        self.c.installed = True
        self.c.status = gui.parse_status(READY)
        self.preview()
        self.assertFalse(self.c.installed)
        self.assertEqual(self.c.status['state'], 'unknown')
        self.assertEqual([op for op, _ in self.backend.calls], ['preview'])
        for op in ('start', 'stop', 'restart', 'pair', 'status', 'doctor', 'logs'):
            self.assertFalse(self.c.request(op, confirmed=True), op)
        self.assertFalse(self.c.request('setup', {'allowPrerequisites': True}))
        self.assertEqual(len(self.backend.calls), 1)

    def test_repair_requires_separate_confirmation_and_exact_own_preview(self):
        self.assertFalse(self.c.request('repair', confirmed=True))
        self.preview()
        self.assertFalse(self.c.request('repair'))
        self.assertFalse(self.c.request('repair', {'allowPrerequisites': True}, confirmed=True))
        for payload, confirmed in (([], True), ('', True), ({}, 'yes'), ({}, 1)):
            self.assertFalse(self.c.request('repair', payload, confirmed=confirmed))
        self.assertEqual(len(self.backend.calls), 1)
        self.assertTrue(self.c.request('repair', confirmed=True))
        self.assertFalse(self.c.installed)
        self.assertIsNone(self.c.preview)
        self.work.pop(0)()
        self.assertFalse(self.c.installed)
        self.assertTrue(self.c.busy)
        self.ui.pop(0)()
        self.assertEqual(self.backend.calls[-1:], [('repair', dict(expectedPreview=PREVIEW, acknowledgement=ACK))])
        self.assertTrue(self.c.installed)
        self.assertEqual(self.c.status['state'], 'ready')

    def test_mutation_ack_failed_readback_stays_disabled_and_refresh_does_not_repeat_repair(self):
        self.preview()
        self.backend.fail_status = True
        self.assertTrue(self.c.request('repair', confirmed=True))
        self.finish()
        self.assertFalse(self.c.installed)
        self.assertEqual(self.c.status['state'], 'unknown')
        self.assertFalse(self.c.request('start'))
        self.assertFalse(self.c.request('repair', confirmed=True))
        self.backend.fail_status = False
        self.assertTrue(self.c.request('status'))
        self.finish()
        self.assertTrue(self.c.installed)
        self.assertEqual([op for op, _ in self.backend.calls], ['preview', 'repair', 'status'])

    def test_repair_failure_no_readback_or_controls_and_redacted_details(self):
        self.preview()
        self.backend.fail_repair = True
        self.c.request('repair', confirmed=True)
        self.finish()
        self.assertEqual([op for op, _ in self.backend.calls], ['preview', 'repair'])
        self.assertFalse(self.c.installed)
        self.assertIsNone(self.c.preview)
        self.assertIn('Unsafe snapshot', self.c.details)
        self.assertNotIn('pair_TEST_SECRET', self.c.details)
        self.assertFalse(self.c.request('status'))
        self.assertTrue(self.c.request('preview'))

    def test_mutation_ack_and_garbage_status_never_enables_controls(self):
        self.preview()
        self.backend.output = 'Done.'
        self.c.request('repair', confirmed=True)
        self.finish()
        self.assertFalse(self.c.installed)
        self.assertEqual(self.c.status['state'], 'unknown')
        self.assertIn('readback', self.c.message.lower())

    def test_failed_helper_reply_is_not_a_mutation_ack_or_permission_to_run_old_status(self):
        self.preview()
        original = self.backend.run
        def refuse(op, payload):
            if op == 'repair':
                self.backend.calls.append((op, payload))
                return dict(ok=False, operation=op, output='Repair refused before publication.', error='Unsafe units')
            return original(op, payload)
        with patch.object(self.backend, 'run', side_effect=refuse):
            self.c.request('repair', confirmed=True)
            self.finish()
        self.assertFalse(self.c.repair_readback_pending)
        self.assertFalse(self.c.installed)
        self.assertFalse(self.c.request('status'))
        self.assertEqual([op for op, _ in self.backend.calls], ['preview', 'repair'])

    def test_auth_cancel_preserves_disabled_state_and_requires_new_review(self):
        self.preview()
        original = self.backend.run
        def cancel(op, payload):
            if op == 'repair':
                self.backend.calls.append((op, payload))
                raise gui.AuthCancelled('Administrator authorization was cancelled.')
            return original(op, payload)
        with patch.object(self.backend, 'run', side_effect=cancel):
            self.c.request('repair', confirmed=True)
            self.finish()
        self.assertFalse(self.c.installed)
        self.assertFalse(self.c.repair_readback_pending)
        self.assertIsNone(self.c.preview)
        self.assertIn('Authorization cancelled', self.c.message)
        self.assertFalse(self.c.request('repair', confirmed=True))
        self.assertEqual([op for op, _ in self.backend.calls], ['preview', 'repair'])

    def test_repeated_failed_refresh_never_unlocks_or_retries_mutation(self):
        self.preview()
        self.backend.fail_status = True
        self.c.request('repair', confirmed=True)
        self.finish()
        for _ in range(2):
            self.assertTrue(self.c.request('status'))
            self.finish()
            self.assertFalse(self.c.installed)
            self.assertTrue(self.c.repair_readback_pending)
        self.assertEqual([op for op, _ in self.backend.calls], ['preview', 'repair', 'status', 'status'])

    def test_duplicate_or_incomplete_readback_never_unlocks(self):
        for output in (READY + 'Application service: inactive\n',
                       READY.replace('HTTPS readiness: yes\n', ''),
                       READY.replace('Address: 192.168.50.10\n', ''),
                       READY.replace('Certificate PIN: ' + PIN, 'Certificate PIN: garbage')):
            with self.subTest(output=output):
                self.preview()
                self.backend.output = output
                self.c.request('repair', confirmed=True)
                self.finish()
                self.assertFalse(self.c.installed)
                self.assertEqual(self.c.status['state'], 'unknown')


class RepairBackendProcessTests(unittest.TestCase):
    def test_real_json_pipe_has_exact_repair_payload_fixed_argv_and_no_mutation_deadline(self):
        import subprocess
        original = subprocess.Popen
        payload = dict(expectedPreview=PREVIEW, acknowledgement=ACK)
        script = ('import sys,json; assert json.load(sys.stdin)==' + repr(payload)
                  + '; print(json.dumps(' + repr(reply('repair', 'Management state published.')) + '))')
        children = []
        def boundary(argv, **kwargs):
            self.assertEqual(argv, ['/usr/bin/pkexec', '/usr/lib/little-game-hub-host/admin', 'repair'])
            self.assertNotIn('shell', kwargs)
            self.assertEqual(kwargs['env']['PATH'], '/usr/sbin:/usr/bin:/sbin:/bin')
            self.assertFalse(set(kwargs['env']) & {'LGH_TEST_ROOT', 'LGH_INSTALLER_TEST_MODE', 'NODE_OPTIONS', 'PYTHONPATH'})
            child = original(['/usr/bin/python3', '-I', '-c', script], **kwargs)
            children.append(child)
            return child
        with patch.object(gui.subprocess, 'Popen', side_effect=boundary), \
             patch.object(gui.time, 'monotonic', side_effect=AssertionError('a mutation must not consult an outer deadline')):
            result = gui.AdminBackend().run('repair', payload)
        self.assertTrue(result['ok'])
        self.assertEqual(result['operation'], 'repair')
        self.assertIsNotNone(children[0].poll())


if __name__ == '__main__':
    unittest.main(verbosity=2)
