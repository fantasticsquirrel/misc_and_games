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
        self.assertEqual(self.calls[-1][0][-3:], ['--provision-prerequisites',
                         '--confirm-prerequisite-provisioning',
                         'I_ACKNOWLEDGE_UBUNTU_24_04_OFFICIAL_REPOSITORY_PROVISIONING'])

    def test_current_is_noop_and_update_selects_update(self):
        for op in ('current', 'update'):
            self.calls.clear()
            p = dict(PREVIEW, operation=op, installedReleaseId=PREVIEW['releaseId'])
            self.results = [subprocess.CompletedProcess([], 0, json.dumps(p), '')]
            reply = self.dispatch('setup', self.setup_request(p))
            self.assertTrue(reply['ok'])
            self.assertEqual(len(self.calls), 1 if op == 'current' else 2)
            if op == 'update':
                self.assertEqual(self.calls[-1][0][:4], [str(self.bundle / 'Install'), 'update', '--yes', '--reviewed-context'])
                self.assertEqual(json.loads(self.calls[-1][0][4]), p)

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
                 'Supported games: capture-globe.conquest.v1, checkers.american.v1, chess.casual.v1\n'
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
        self.assertIsNone(self.calls[-1][1]['timeout'])
        for operation in ('start', 'stop', 'restart', 'pair'):
            request = {'displayName': 'Alex'} if operation == 'pair' else {}
            self.assertTrue(self.dispatch(operation, request)['ok'])
            self.assertIsNone(self.calls[-1][1]['timeout'])


if __name__ == '__main__':
    from unittest import mock
    unittest.main()
