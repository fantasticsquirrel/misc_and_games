"""One authorization per requested action; isolated helper seams, no host changes."""
import importlib.machinery
import importlib.util
import json
from pathlib import Path
import subprocess
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]


def load(name, path):
    loader = importlib.machinery.SourceFileLoader(name, str(path))
    spec = importlib.util.spec_from_loader(name, loader)
    module = importlib.util.module_from_spec(spec)
    loader.exec_module(module)
    return module


admin = load('authorization_admin', ROOT / 'desktop/admin')
gui = load('authorization_gui', ROOT / 'desktop/gui.py')
PREVIEW = dict(operation='current', releaseId='0.1.14-1111111111111111',
               installedReleaseId='0.1.14-1111111111111111', bindAddress='192.168.50.10',
               interfaceName='lan0', allowedSubnet='192.168.50.0/24', gateway='192.168.50.1',
               port=8443, serverName='Games', missingPrerequisites=[])
READY = ('Database service: active\nApplication service: active\nHTTPS readiness: yes\n'
         'Address: 192.168.50.10\nPort: 8443\nCertificate PIN: sha256/' + 'A' * 43 + '=\n')


class AuthorizationFlowTests(unittest.TestCase):
    def setUp(self):
        self.calls = []
        self.preview = dict(PREVIEW)
        self.status_result = subprocess.CompletedProcess([], 0, READY, '')
        self.action_result = subprocess.CompletedProcess([], 0, 'Action completed.\n', '')
        # Explicit test-only substitution. No production flag grants root or
        # overrides trusted paths; no real manager command is ever executed.
        root = patch.object(admin.os, 'geteuid', return_value=0)
        paths = patch.object(admin, 'validate_paths')
        root.start()
        self.validation = paths.start()
        self.addCleanup(root.stop)
        self.addCleanup(paths.stop)

    def runner(self, argv, **kwargs):
        self.calls.append((argv, kwargs))
        operation = argv[1]
        result = (subprocess.CompletedProcess([], 0, json.dumps(self.preview), '')
                  if operation == 'preview' else self.status_result if operation == 'status'
                  else self.action_result)
        if isinstance(result, Exception):
            raise result
        return result

    def handle(self, operation, payload=None):
        return admin.handle(operation, {} if payload is None else payload, runner=self.runner)

    def test_installed_preview_returns_status_in_same_authorized_reply(self):
        reply = self.handle('preview')
        self.assertTrue(reply['ok'])
        self.assertEqual(reply['status']['output'], READY)
        self.assertEqual([argv[1] for argv, _ in self.calls], ['preview', 'status'])
        self.assertEqual([call.args[1] for call in self.validation.call_args_list], ['preview', 'status'])
        self.assertTrue(all(kwargs['timeout'] == 120 for _, kwargs in self.calls))

    def test_fresh_preview_never_attempts_nonexistent_manager(self):
        self.preview.update(operation='install', installedReleaseId=None)
        reply = self.handle('preview')
        self.assertTrue(reply['ok'])
        self.assertNotIn('status', reply)
        self.assertEqual([argv[1] for argv, _ in self.calls], ['preview'])

    def test_each_lifecycle_action_retains_mutation_deadline_and_one_bounded_readback(self):
        for operation in ('start', 'stop', 'restart'):
            with self.subTest(operation=operation):
                self.calls.clear()
                reply = self.handle(operation)
                self.assertTrue(reply['ok'])
                self.assertTrue(reply['status']['ok'])
                self.assertEqual([argv[1] for argv, _ in self.calls], [operation, 'status'])
                self.assertIsNone(self.calls[0][1]['timeout'])
                self.assertEqual(self.calls[1][1]['timeout'], 120)

    def test_only_local_view_reads_use_short_deadline_mutations_remain_unbounded(self):
        pending = dict(requestId='11111111-1111-4111-8111-111111111111',
                       displayName='Alex', deviceLabel='Phone', comparisonCode='004210',
                       expiresAt='2027-01-15T08:05:00.000Z')
        cases = [(name, {}, 12) for name in ('devices', 'pairing-requests')]
        cases += [(name, {}, 120) for name in ('status', 'doctor', 'logs')]
        cases += [(name, {}, None) for name in ('start', 'stop', 'restart')]
        cases += [('pair', {'displayName': 'Phone'}, None)]
        cases += [(name, {'request': pending}, None) for name in ('pairing-approve', 'pairing-deny')]
        for operation, payload, deadline in cases:
            calls = []
            def refused(argv, **kwargs):
                calls.append((argv, kwargs))
                # A failed result avoids readback; selection must precede parsing.
                return subprocess.CompletedProcess(argv, 1, '', '')
            with self.subTest(operation=operation):
                reply = admin.handle(operation, payload, runner=refused)
                self.assertFalse(reply['ok'])
                self.assertEqual(len(calls), 1)
                self.assertEqual(calls[0][0][1], operation)
                self.assertEqual(calls[0][1]['timeout'], deadline)
        # Setup's initial preview remains a long read, not a mutation deadline.
        self.preview.update(operation='install', installedReleaseId=None)
        self.calls.clear()
        self.assertTrue(self.handle('setup', dict(expectedPreview=self.preview, allowPrerequisites=False))['ok'])
        self.assertEqual([(argv[1], kw['timeout']) for argv, kw in self.calls],
                         [('preview', 120), ('install', None), ('status', 120)])

    def test_setup_rechecks_review_then_returns_readback_without_new_authorization(self):
        self.preview.update(operation='install', installedReleaseId=None)
        reply = self.handle('setup', dict(expectedPreview=self.preview, allowPrerequisites=False))
        self.assertTrue(reply['ok'])
        self.assertTrue(reply['status']['ok'])
        self.assertEqual([argv[1] for argv, _ in self.calls], ['preview', 'install', 'status'])
        self.assertEqual([call.args[1] for call in self.validation.call_args_list], ['setup', 'status'])

    def test_failed_action_does_not_readback_or_claim_success(self):
        self.action_result = subprocess.CompletedProcess([], 1, 'Refused.\n', '')
        reply = self.handle('start')
        self.assertFalse(reply['ok'])
        self.assertNotIn('status', reply)
        self.assertEqual([argv[1] for argv, _ in self.calls], ['start'])

    def test_failed_readback_does_not_erase_successful_action_ack(self):
        for result in (subprocess.CompletedProcess([], 1, '', 'Readback refused.'),
                       subprocess.TimeoutExpired(['status'], 120, output=b'partial')):
            with self.subTest(result=result):
                self.calls.clear()
                self.status_result = result
                reply = self.handle('start')
                self.assertTrue(reply['ok'])
                self.assertEqual(reply['output'], 'Action completed.\n')
                self.assertFalse(reply['status']['ok'])
                self.assertEqual([argv[1] for argv, _ in self.calls], ['start', 'status'])

    def test_pair_logs_doctor_and_standalone_status_do_not_add_calls(self):
        for operation in ('pair', 'logs', 'doctor', 'status'):
            with self.subTest(operation=operation):
                self.calls.clear()
                reply = self.handle(operation, {'displayName': 'Phone'} if operation == 'pair' else {})
                self.assertTrue(reply['ok'])
                self.assertNotIn('status', reply)
                self.assertEqual(len(self.calls), 1)

    def test_controller_helper_bridge_uses_one_backend_call_per_action(self):
        outer_calls = []
        handle = self.handle
        class Backend:
            def run(_, operation, payload):
                outer_calls.append(operation)
                return handle(operation, payload)
        controller = gui.Controller(Backend(), lambda fn: fn(), lambda: None, launch=lambda fn: fn())
        self.assertTrue(controller.request('preview'))
        self.assertEqual(controller.status['state'], 'ready')
        self.assertEqual(outer_calls, ['preview'])
        self.assertTrue(controller.request('start'))
        self.assertEqual(controller.status['state'], 'ready')
        self.assertEqual(outer_calls, ['preview', 'start'])

    def test_missing_or_mismatched_readback_never_falls_back_to_second_password_prompt(self):
        for status in (None, {}, dict(ok=True, operation='pair', output=READY)):
            with self.subTest(status=status):
                outer_calls = []
                class Backend:
                    def run(_, operation, payload):
                        outer_calls.append(operation)
                        return dict(ok=True, operation=operation, output='', status=status)
                controller = gui.Controller(Backend(), lambda fn: fn(), lambda: None, launch=lambda fn: fn())
                controller.installed = True
                self.assertTrue(controller.request('start'))
                self.assertEqual(outer_calls, ['start'])
                self.assertEqual(controller.status['state'], 'unknown')
                self.assertIn('Could not verify', controller.message)


if __name__ == '__main__':
    unittest.main()
