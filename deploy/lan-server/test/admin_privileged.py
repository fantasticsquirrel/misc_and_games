#!/usr/bin/python3
"""Root-helper boundary tests. Never invoke real host management commands."""
import importlib.machinery
import importlib.util
import io
import json
import os
from pathlib import Path
import stat
import subprocess
import tempfile
import unittest
from unittest import mock

ADMIN = Path(__file__).resolve().parents[1] / 'desktop/admin'
PREVIEW = dict(operation='install', releaseId='0.1.14-1111111111111111',
               installedReleaseId=None, bindAddress='192.168.50.10', interfaceName='lan0',
               allowedSubnet='192.168.50.0/24', gateway='192.168.50.1', port=8443,
               serverName='Little Game Hub', missingPrerequisites=[])


def load_admin():
    if not ADMIN.is_file():
        raise AssertionError('secure graphical admin helper has not been implemented')
    loader = importlib.machinery.SourceFileLoader('lgh_admin_test_target', str(ADMIN))
    spec = importlib.util.spec_from_loader(loader.name, loader)
    assert spec is not None
    module = importlib.util.module_from_spec(spec)
    loader.exec_module(module)
    return module


class AdminTests(unittest.TestCase):
    def setUp(self):
        if os.geteuid() != 0:
            self.fail('run test:ubuntu-host-admin as root in a disposable environment')
        self.admin = load_admin()
        # Root-owned runtime scratch exists on supported Ubuntu/CI hosts; never
        # assume the developer\'s home or a Hermes installation is present.
        self.temp = tempfile.TemporaryDirectory(prefix='lgh-admin-', dir=os.environ.get('LGH_PRIVILEGED_TEST_TMPDIR', '/run'))
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.helper = self.root / 'usr/lib/little-game-hub-host/admin'
        self.bundle = self.helper.parent / 'bundle'
        self.manager = self.root / 'usr/local/sbin/little-game-hub'
        self.bundle.mkdir(parents=True)
        self.manager.parent.mkdir(parents=True)
        for path in (self.helper, self.bundle / 'Install', self.manager):
            path.write_text('#!/bin/false\n')
            path.chmod(0o755)
        self.paths = self.admin.Paths(self.helper, self.bundle, self.manager)
        self.calls = []
        self.results = []

    def runner(self, argv, **kwargs):
        self.calls.append((argv, kwargs))
        if self.results:
            result = self.results.pop(0)
            if isinstance(result, BaseException):
                raise result
            return result
        return subprocess.CompletedProcess(argv, 0, json.dumps(PREVIEW) if argv[-1] == 'preview' else 'Done.\n', '')

    def dispatch(self, operation, request=None):
        return self.admin.handle(operation, {} if request is None else request,
                                 paths=self.paths, runner=self.runner)

    def setup_request(self, preview=None, allow=False):
        return {'expectedPreview': PREVIEW.copy() if preview is None else preview,
                'allowPrerequisites': allow}

    def repair_preview(self):
        return dict(PREVIEW, operation='repair', installedReleaseId='0.1.14-ae087c077ef8d0b8',
                    repair=dict(sourceRevision='d436cbf3137cc786ca12f1aa7be68136ba9c7dd1',
                                hostFingerprint='a' * 64, inputFingerprint='b' * 64,
                                certificatePin='sha256/' + 'A' * 43 + '=',
                                applicationService='inactive', databaseService='active'))

    def repair_request(self, preview=None):
        return dict(expectedPreview=self.repair_preview() if preview is None else preview,
                    acknowledgement='I_ACKNOWLEDGE_REPAIR_ON_ORIGINAL_HOST_PRESERVING_EXISTING_DATA_AND_IDENTITIES')

    def test_repair_repreviews_fixed_bundle_and_exact_ack_then_status_without_provision(self):
        preview = self.repair_preview()
        self.results = [subprocess.CompletedProcess([], 0, json.dumps(preview), '')]
        reply = self.dispatch('preview')
        self.assertTrue(reply['ok'], reply)
        self.assertEqual(reply['preview'], preview)
        self.calls.clear()
        self.results = [subprocess.CompletedProcess([], 0, json.dumps(preview), '')]
        request = self.repair_request(preview)
        reply = self.dispatch('repair', request)
        self.assertTrue(reply['ok'], reply)
        self.assertEqual(len(self.calls), 3)
        self.assertEqual(self.calls[0][0], [str(self.bundle / 'Install'), 'preview'])
        argv, kwargs = self.calls[1]
        self.assertEqual(argv, [str(self.bundle / 'Install'), 'repair', '--yes', '--reviewed-context',
                              json.dumps(preview, ensure_ascii=True, allow_nan=False, separators=(',', ':')),
                              '--repair-acknowledgement', request['acknowledgement']])
        self.assertIsNone(kwargs['timeout'])
        self.assertEqual(kwargs['env'], self.admin.clean_environment())
        self.assertNotIn('shell', kwargs)
        self.assertEqual(self.calls[2][0], [str(self.manager), 'status'])
        self.assertEqual(self.calls[2][1]['timeout'], 120)
        self.assertTrue(reply['status']['ok'])

    def test_repair_any_valid_reviewed_context_drift_refused_before_mutation(self):
        preview = self.repair_preview()
        changes = [(None, 'releaseId', '0.1.14-2222222222222222'),
                   (None, 'bindAddress', '192.168.50.11'),
                   (None, 'serverName', 'Different name'),
                   ('repair', 'hostFingerprint', 'c' * 64),
                   ('repair', 'inputFingerprint', 'd' * 64),
                   ('repair', 'certificatePin', 'sha256/' + 'B' * 42 + 'A='),
                   ('repair', 'applicationService', 'active'),
                   ('repair', 'databaseService', 'inactive')]
        import copy
        for nested, field, value in changes:
            changed = copy.deepcopy(preview)
            (changed[nested] if nested else changed)[field] = value
            self.calls.clear()
            self.results = [subprocess.CompletedProcess([], 0, json.dumps(changed), '')]
            reply = self.dispatch('repair', self.repair_request(preview))
            self.assertFalse(reply['ok'], (field, reply))
            self.assertIn('changed', reply['error'])
            self.assertEqual(len(self.calls), 1)
            self.assertEqual(self.calls[0][0][-1], 'preview')

    def test_repair_ack_and_payload_rejected_before_any_child(self):
        request = self.repair_request()
        for invalid in ({}, {'expectedPreview': self.repair_preview()},
                        dict(request, acknowledgement=True), dict(request, acknowledgement='yes'),
                        dict(request, allowPrerequisites=True), dict(request, argv=['/bin/sh']),
                        dict(request, expectedPreview=PREVIEW)):
            self.assertFalse(self.dispatch('repair', invalid)['ok'], invalid)
        for allow in (True, False):
            self.assertFalse(self.dispatch('setup', self.setup_request(self.repair_preview(), allow))['ok'])
        self.assertEqual(self.calls, [])

    def test_repair_preview_invalid_and_mutation_failure_preserve_failure_diagnostics(self):
        preview = self.repair_preview()
        for result in (subprocess.CompletedProcess([], 2, '', 'Unsafe legacy tree'),
                       subprocess.CompletedProcess([], 0, json.dumps(preview), 'warning')):
            self.calls.clear()
            self.results = [result]
            reply = self.dispatch('repair', self.repair_request())
            self.assertFalse(reply['ok'])
            self.assertEqual(len(self.calls), 1)
        self.calls.clear()
        self.results = [subprocess.CompletedProcess([], 0, json.dumps(preview), ''),
                        subprocess.CompletedProcess([], 1, 'Snapshot retained. No data removed.', 'Repair refused.')]
        reply = self.dispatch('repair', self.repair_request())
        self.assertFalse(reply['ok'])
        self.assertIn('Snapshot retained', reply['output'])
        self.assertIn('Repair refused', reply['output'])
        self.assertEqual(len(self.calls), 2)
        self.assertIsNone(self.calls[-1][1]['timeout'])

    def test_repair_requires_trusted_existing_manager_before_mutation(self):
        self.manager.chmod(0o777)
        self.assertFalse(self.dispatch('repair', self.repair_request())['ok'])
        self.assertEqual(self.calls, [])

    def test_controller_through_real_helper_runner_and_disposable_bundle_scripts(self):
        # Real controller -> handle -> bounded subprocess runner; only the
        # installed paths and the core Install/manager are disposable fixtures.
        spec = importlib.util.spec_from_file_location('admin_bridge_gui', ADMIN.with_name('gui.py'))
        assert spec is not None and spec.loader is not None
        gui = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(gui)
        preview = self.repair_preview()
        request = self.repair_request(preview)
        expected = ['repair', '--yes', '--reviewed-context',
                    json.dumps(preview, ensure_ascii=True, allow_nan=False, separators=(',', ':')),
                    '--repair-acknowledgement', request['acknowledgement']]
        (self.bundle / 'Install').write_text(
            '#!/usr/bin/python3 -I\nimport json,sys\n'
            'if sys.argv[1:] == ["preview"]:\n    print(json.dumps(' + repr(preview) + '))\n'
            'else:\n    assert sys.argv[1:] == ' + repr(expected) + '\n    print("Repair fixture acknowledged.")\n')
        ready = ('Database service: active\nApplication service: active\nHTTPS readiness: yes\n'
                 'Address: 192.168.50.10\nPort: 8443\nCertificate PIN: sha256/' + 'A' * 43 + '=\n')
        self.manager.write_text('#!/usr/bin/python3 -I\nimport sys\nassert sys.argv[1:] == ["status"]\nprint(' + repr(ready) + ', end="")\n')
        calls, work, ui = [], [], []
        admin, paths = self.admin, self.paths
        def fixture_runner(argv, **kwargs):
            # /run may be mounted noexec. Interpret only these already trusted
            # disposable Python fixtures; production never has this adapter.
            self.assertIn(argv[0], (str(self.bundle / 'Install'), str(self.manager)))
            return admin.run_process(['/usr/bin/python3', '-I', *argv], **kwargs)
        class Bridge:
            def run(self, operation, payload):
                calls.append((operation, payload))
                return admin.handle(operation, payload, paths=paths, runner=fixture_runner)
        controller = gui.Controller(Bridge(), ui.append, lambda: None, launch=work.append)
        self.assertTrue(controller.request('preview'))
        work.pop(0)()
        ui.pop(0)()
        self.assertEqual(controller.preview, preview, controller.message + '\n' + controller.details)
        self.assertEqual([op for op, _ in calls], ['preview'])
        self.assertFalse(controller.installed)
        self.assertTrue(controller.request('repair', confirmed=True))
        work.pop(0)()
        self.assertFalse(controller.installed)
        ui.pop(0)()
        self.assertEqual([op for op, _ in calls], ['preview', 'repair'])
        self.assertEqual(calls[1][1], request)
        self.assertTrue(controller.installed, controller.message)
        self.assertEqual(controller.status['state'], 'ready')

    def test_preview_and_clean_environment(self):
        with mock.patch.dict(os.environ, {'LGH_TEST_ROOT': '/bad', 'NODE_OPTIONS': '--evil',
                                                   'PYTHONPATH': '/bad', 'HOME': '/bad', 'BASH_ENV': '/bad'}):
            reply = self.dispatch('preview')
        self.assertTrue(reply['ok'])
        self.assertEqual(reply['preview'], PREVIEW)
        argv, kwargs = self.calls[0]
        self.assertEqual(argv, [str(self.bundle / 'Install'), 'preview'])
        self.assertEqual(kwargs['env']['PATH'], '/usr/sbin:/usr/bin:/sbin:/bin')
        self.assertEqual(kwargs['env']['HOME'], '/nonexistent')
        self.assertFalse(set(kwargs['env']) & {'LGH_TEST_ROOT', 'NODE_OPTIONS', 'PYTHONPATH', 'BASH_ENV'})
        self.assertNotIn('shell', kwargs)

    def test_setup_rechecks_then_uses_only_fixed_install(self):
        reply = self.dispatch('setup', self.setup_request())
        self.assertTrue(reply['ok'])
        self.assertEqual(self.calls[0][0], [str(self.bundle / 'Install'), 'preview'])
        self.assertEqual(self.calls[1][0][:4], [str(self.bundle / 'Install'), 'install', '--yes', '--reviewed-context'])
        self.assertEqual(json.loads(self.calls[1][0][4]), PREVIEW)

    def test_all_preview_identity_fields_must_match(self):
        for field in PREVIEW:
            self.calls.clear()
            changed = PREVIEW.copy()
            changed[field] = ['changed'] if field == 'missingPrerequisites' else 'changed'
            reply = self.dispatch('setup', self.setup_request(changed))
            self.assertFalse(reply['ok'], field)
            self.assertFalse(any('install' in call[0][1:] for call in self.calls), field)

    def test_missing_prerequisites_require_separate_boolean_consent(self):
        preview = dict(PREVIEW, missingPrerequisites=['postgresql-server'])
        self.results = [subprocess.CompletedProcess([], 0, json.dumps(preview), '')]
        self.assertFalse(self.dispatch('setup', self.setup_request(preview))['ok'])
        self.assertEqual(len(self.calls), 1)
        self.calls.clear()
        self.results = [subprocess.CompletedProcess([], 0, json.dumps(preview), '')]
        self.assertTrue(self.dispatch('setup', self.setup_request(preview, True))['ok'])
        self.assertEqual(self.calls[-2][0][-3:], ['--provision-prerequisites',
                         '--confirm-prerequisite-provisioning',
                         'I_ACKNOWLEDGE_UBUNTU_24_04_OFFICIAL_REPOSITORY_PROVISIONING'])

    def test_current_is_noop_and_update_selects_update(self):
        for op in ('current', 'update'):
            self.calls.clear()
            p = dict(PREVIEW, operation=op, installedReleaseId=PREVIEW['releaseId'])
            self.results = [subprocess.CompletedProcess([], 0, json.dumps(p), '')]
            reply = self.dispatch('setup', self.setup_request(p))
            self.assertTrue(reply['ok'])
            self.assertEqual(len(self.calls), 2 if op == 'current' else 3)
            if op == 'update':
                self.assertEqual(self.calls[-2][0][:4], [str(self.bundle / 'Install'), 'update', '--yes', '--reviewed-context'])
                self.assertEqual(json.loads(self.calls[-2][0][4]), p)

    def test_rejects_actions_arguments_and_malformed_requests(self):
        for action in ('uninstall', 'help', '/bin/sh', 'install', '--version'):
            self.assertFalse(self.dispatch(action)['ok'])
        for request in ({}, {'expectedPreview': PREVIEW}, self.setup_request(allow='true'),
                        dict(self.setup_request(), path='/tmp/bundle')):
            self.assertFalse(self.dispatch('setup', request)['ok'])
        self.assertFalse(self.dispatch('start', {'args': ['--evil']})['ok'])
        self.assertEqual(self.calls, [])

    def test_pair_name_is_one_argument_and_not_logged(self):
        name = 'Alex $(touch /bad); --help'
        self.results = [subprocess.CompletedProcess([], 0, 'pair_PRIVATE_CODE', '')]
        reply = self.dispatch('pair', {'displayName': name})
        self.assertTrue(reply['ok'])
        self.assertEqual(self.calls[-1][0], [str(self.manager), 'pair', name])
        self.assertIn('pair_PRIVATE_CODE', reply['output'])
        for bad in ('', ' x ', 'x\n', '\x00', '\u202eX', 'x' * 65):
            self.assertFalse(self.dispatch('pair', {'displayName': bad})['ok'])

    def test_trust_failures_never_start_child(self):
        for path in (self.helper, self.helper.parent, self.bundle, self.bundle / 'Install', self.manager):
            mode = path.stat().st_mode
            path.chmod(mode | stat.S_IWGRP)
            self.assertFalse(self.dispatch('preview')['ok'], str(path))
            path.chmod(mode)
        nested = self.bundle / 'payload'
        nested.mkdir()
        nested.chmod(0o777)
        self.assertFalse(self.dispatch('preview')['ok'])
        nested.chmod(0o755)
        (nested / 'link').symlink_to('/etc/passwd')
        self.assertFalse(self.dispatch('preview')['ok'])
        self.assertEqual(self.calls, [])

    def test_symlink_and_hardlink_manager_refused(self):
        self.manager.unlink()
        self.manager.symlink_to(self.helper)
        self.assertFalse(self.dispatch('status')['ok'])
        self.manager.unlink()
        os.link(self.helper, self.manager)
        self.assertFalse(self.dispatch('status')['ok'])
        self.assertEqual(self.calls, [])

    def test_stopped_status_is_success_only_with_exact_validated_report(self):
        valid = ('Release: 0.1.14-1111111111111111\nWire protocol: 3 (app and server must match)\n'
                 'Supported games: battleship.naval.v1, capture-globe.conquest.v1, checkers.american.v1, chess.casual.v1\n'
                 'Database service: inactive\nApplication service: inactive\nHTTPS readiness: no\n'
                 'Address: 192.168.50.10\nPort: 8443\nCertificate PIN: sha256/' + 'A' * 43 + '=\n')
        self.results = [subprocess.CompletedProcess([], 1, valid, '')]
        self.assertTrue(self.dispatch('status')['ok'])
        for output, error in [('', 'installer state is missing'), (valid, 'validation refused'),
                              ('Database service: inactive\n', ''), (valid, 'timed out')]:
            self.results = [subprocess.CompletedProcess([], 1, output, error)]
            self.assertFalse(self.dispatch('status')['ok'])
        self.results = [subprocess.CompletedProcess([], -15, valid, '')]
        self.assertFalse(self.dispatch('status')['ok'])

    def test_child_failures_and_timeout_are_not_success(self):
        for result in (subprocess.CompletedProcess([], 7, 'partial', 'refused'),
                       subprocess.TimeoutExpired(['fake'], 1, output=b'partial')):
            self.results = [result]
            reply = self.dispatch('start')
            self.assertFalse(reply['ok'])
        self.results = [subprocess.CompletedProcess([], 0, json.dumps(PREVIEW), ''),
                        subprocess.TimeoutExpired(['fake'], 1, output=b'partial')]
        reply = self.dispatch('setup', self.setup_request())
        self.assertFalse(reply['ok'])
        self.assertIn('indeterminate', reply['error'].lower())

    def test_cli_bounded_strict_stdin_and_no_overrides(self):
        for args, raw in [(['preview', '--bundle', '/tmp/x'], b'{}'), (['start'], b'[]'),
                          (['start'], b'{"x":1,"x":2}'), (['start'], b'{}garbage'),
                          (['start'], b' ' * 20000), (['start'], b'{"x":NaN}')]:
            output = io.StringIO()
            rc = self.admin.main(args, stdin=io.BytesIO(raw), stdout=output)
            self.assertNotEqual(rc, 0)
            self.assertFalse(json.loads(output.getvalue())['ok'])
        self.assertEqual(self.admin.read_request(io.BytesIO(b'')), {})

    def test_output_bound(self):
        self.results = [subprocess.CompletedProcess([], 1, 'x' * 200000, '')]
        reply = self.dispatch('logs')
        self.assertLessEqual(len(reply['output']), 65536)

    def test_nonroot_and_untrusted_owners_fail_before_child(self):
        with mock.patch.object(os, 'geteuid', return_value=1000):
            self.assertFalse(self.dispatch('preview')['ok'])
        for path in (self.helper, self.bundle, self.bundle / 'Install', self.manager):
            os.chown(path, 65534, -1)
            try:
                self.assertFalse(self.dispatch('preview')['ok'])
            finally:
                os.chown(path, 0, -1)
        self.assertEqual(self.calls, [])

    def test_fresh_manager_absence_allowed_only_for_preview_setup(self):
        self.manager.unlink()
        self.assertTrue(self.dispatch('preview')['ok'])
        self.assertTrue(self.dispatch('setup', self.setup_request())['ok'])
        self.calls.clear()
        self.assertFalse(self.dispatch('status')['ok'])
        self.assertEqual(self.calls, [])

    def test_real_runner_drains_bounded_stdout_stderr_and_returns_exit(self):
        import sys
        result = self.admin.run_process([sys.executable, '-I', '-c',
                    'import os; os.write(1,b"x"*200000); os.write(2,b"y"*200000); raise SystemExit(7)'],
                    env=self.admin.clean_environment(), timeout=5)
        self.assertEqual(result.returncode, 7)
        self.assertLess(len(result.stdout), 33000)
        self.assertLess(len(result.stderr), 33000)
        self.assertIn('[output truncated]', result.stdout)
        with self.assertRaises(subprocess.TimeoutExpired):
            self.admin.run_process([sys.executable, '-I', '-c', 'import time; time.sleep(5)'],
                                   env=self.admin.clean_environment(), timeout=0.1)

    def test_mutating_actions_never_have_an_outer_kill_deadline(self):
        self.assertTrue(self.dispatch('setup', self.setup_request())['ok'])
        self.assertIsNone(self.calls[-2][1]['timeout'])
        self.assertEqual(self.calls[-1][1]['timeout'], 120)
        for operation in ('start', 'stop', 'restart', 'pair'):
            request = {'displayName': 'Alex'} if operation == 'pair' else {}
            self.assertTrue(self.dispatch(operation, request)['ok'])
            mutation = self.calls[-1 if operation == 'pair' else -2]
            self.assertIsNone(mutation[1]['timeout'])


if __name__ == '__main__':
    from unittest import mock
    unittest.main()
