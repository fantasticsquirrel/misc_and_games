"""Public status fails closed, never exposes private diagnostics or root control."""
import importlib.machinery
import importlib.util
import io
import json
import os
from pathlib import Path
import stat
import subprocess
import sys
import unittest
from unittest.mock import patch
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]


def load(name, path):
    loader = importlib.machinery.SourceFileLoader(name, str(path))
    spec = importlib.util.spec_from_loader(name, loader)
    module = importlib.util.module_from_spec(spec)
    loader.exec_module(module)
    return module


public = load('public_status', ROOT / 'desktop/public-status')
gui = load('public_status_gui', ROOT / 'desktop/gui.py')
builder = load('public_status_builder', ROOT / 'make-deb.py')
READY = ('Database service: active\nApplication service: active\nHTTPS readiness: yes\n'
         'Address: 192.168.50.10\nPort: 8443\nCertificate PIN: sha256/' + 'A' * 43 + '=\n')
SECRET = 'pair_SYNTHETIC_PRIVATE_DO_NOT_EXPOSE'


def result(output=READY, **changes):
    response = dict(ok=True, operation='status', output=output)
    response.update(changes)
    return subprocess.CompletedProcess([], 0, json.dumps(response).encode(), b'')


class PublicStatusTests(unittest.TestCase):
    def main(self, args=None, raw=b'{}', status=None, uid=0):
        output = io.StringIO()
        with patch.object(public.os, 'geteuid', return_value=uid), \
             patch.object(public, 'trusted_executable') as trust, \
             patch.object(public, 'run_status', return_value=result() if status is None else status) as run:
            code = public.main([] if args is None else args, stdin=io.BytesIO(raw), stdout=output)
        return code, json.loads(output.getvalue()), trust, run

    def test_public_output_reconstructed_only_from_validated_whitelist(self):
        raw = 'Release: 0.1.14-private\nPrivate key: SECRET\nPairing: ' + SECRET + '\n' + READY
        self.assertEqual(public.public_output(result(raw)), READY)
        code, reply, trust, run = self.main(status=result(raw))
        self.assertEqual(code, 0)
        self.assertEqual(reply, dict(ok=True, operation='status', output=READY))
        self.assertEqual([call.args[0] for call in trust.call_args_list], [public.HELPER, public.ADMIN])
        run.assert_called_once_with()
        self.assertNotIn(SECRET, json.dumps(reply))

    def test_refuses_all_arguments_nonempty_json_oversize_stdin_and_nonroot_before_child(self):
        for args, raw, uid in [(['start'], b'{}', 0), (['--help'], b'{}', 0),
                               (['/tmp/anything'], b'{}', 0), ([], b'{"operation":"start"}', 0),
                               ([], b'{"path":"/etc/shadow"}', 0), ([], b'[]', 0),
                               ([], b' ' * 17, 0), ([], b'{}', 1000)]:
            with self.subTest(args=args, raw=raw, uid=uid):
                code, reply, trust, run = self.main(args, raw, uid=uid)
                self.assertEqual(code, 1)
                self.assertEqual(reply['output'], '')
                self.assertEqual(reply['error'], public.UNAVAILABLE)
                trust.assert_not_called()
                run.assert_not_called()

    def test_accepts_only_empty_bounded_input(self):
        for raw in (b'', b'{}', b' \n{}\n'):
            self.assertEqual(self.main(raw=raw)[0], 0)

    def test_partial_duplicate_or_injected_public_fields_fail_closed(self):
        outputs = [READY + 'Database service: inactive\n', READY.replace('HTTPS readiness: yes\n', ''),
                   READY.replace('Address: 192.168.50.10', 'Address: 8.8.8.8'),
                   READY.replace('Address: 192.168.50.10', 'Address: 127.0.0.1'),
                   READY.replace('Port: 8443', 'Port: 443'), READY.replace('Port: 8443', 'Port: 65536'),
                   READY.replace('Port: 8443', 'Port: 8443; echo secret'),
                   READY.replace('Database service: active', 'Database service: ' + SECRET),
                   READY.replace('HTTPS readiness: yes', 'HTTPS readiness: ' + SECRET),
                   READY.replace('sha256/' + 'A' * 43 + '=', SECRET),
                   READY.replace('sha256/' + 'A' * 43 + '=', 'sha256/' + 'A' * 42 + 'B=')]
        for output in outputs:
            with self.subTest(output=output):
                with self.assertRaises((public.Refusal, ValueError)):
                    public.public_output(result(output))
                code, reply, _, _ = self.main(status=result(output))
                self.assertEqual(code, 1)
                self.assertNotIn(SECRET, json.dumps(reply))
                self.assertEqual(reply['output'], '')

    def test_failed_admin_or_malformed_json_never_exposes_output_error_or_exception(self):
        bad = [subprocess.CompletedProcess([], 1, SECRET.encode(), SECRET.encode()),
               subprocess.CompletedProcess([], 0, SECRET.encode(), b''),
               subprocess.CompletedProcess([], 0, b'[]', b''),
               subprocess.CompletedProcess([], 0, b'{"ok":true,"ok":true}', b''),
               subprocess.CompletedProcess([], 0, b'x' * (public.MAX_OUTPUT + 1), b''),
               result(ok=False, error=SECRET), result(operation='pair'), result(extra=SECRET)]
        for status in bad:
            code, reply, _, _ = self.main(status=status)
            self.assertEqual(code, 1)
            self.assertEqual(reply, dict(ok=False, operation='status', output='', error=public.UNAVAILABLE))
        for exception in (OSError(SECRET), ValueError(SECRET), public.Refusal(SECRET)):
            output = io.StringIO()
            with patch.object(public.os, 'geteuid', return_value=0), \
                 patch.object(public, 'trusted_executable', side_effect=exception), \
                 patch.object(public, 'run_status') as run:
                self.assertEqual(public.main([], stdin=io.BytesIO(b''), stdout=output), 1)
                run.assert_not_called()
            self.assertNotIn(SECRET, output.getvalue())

    def test_trusted_path_refuses_nonroot_writable_symlink_hardlink_or_nonexecutable(self):
        target = Path('/usr/lib/little-game-hub-host/admin')
        def info(mode, uid=0, links=1):
            return os.stat_result((mode, 1, 1, links, uid, 0, 100, 0, 0, 0))
        good_dir = info(stat.S_IFDIR | 0o755)
        good_file = info(stat.S_IFREG | 0o755)
        for bad_path in (target, target.parent):
            modes = [info(stat.S_IFREG | 0o755, uid=1000), info(stat.S_IFREG | 0o777),
                     info(stat.S_IFLNK | 0o755), info(stat.S_IFREG | 0o644),
                     info(stat.S_IFREG | 0o755, links=2)]
            for bad in modes:
                with patch.object(Path, 'lstat', autospec=True, side_effect=lambda path: bad if path == bad_path else good_file if path == target else good_dir):
                    with self.assertRaises(public.Refusal):
                        public.trusted_executable(target)
        with patch.object(Path, 'lstat', autospec=True, side_effect=lambda path: good_file if path == target else good_dir):
            public.trusted_executable(target)

    def test_gui_keeps_public_status_device_management_and_general_admin_separate(self):
        self.assertEqual(gui.admin_argv('status'), ['/usr/bin/pkexec', '/usr/lib/little-game-hub-host/public-status'])
        self.assertEqual(gui.admin_argv('pair'), ['/usr/bin/pkexec', '/usr/lib/little-game-hub-host/device-admin', 'pair'])
        for operation in ('devices', 'pairing-requests'):
            self.assertEqual(gui.admin_argv(operation), ['/usr/bin/pkexec', '/usr/lib/little-game-hub-host/local-view', operation])
        for operation in set(gui.OPERATIONS) - {'status', 'devices', 'pair', 'pairing-requests'}:
            self.assertEqual(gui.admin_argv(operation), ['/usr/bin/pkexec', '/usr/lib/little-game-hub-host/admin', operation])

    def test_policy_retains_only_device_authority_never_general_admin(self):
        actions = {action.get('id'): action for action in ET.fromstring(builder.POLICY).findall('action')}
        base = 'com.fantasticsquirrel.little-game-hub-host.'
        self.assertEqual(set(actions), {base + 'manage', base + 'status', base + 'devices', base + 'local-view'})
        for name, authorization, executable in [('manage', 'auth_admin', 'admin'), ('status', 'yes', 'public-status'), ('devices', 'auth_admin_keep', 'device-admin'), ('local-view', 'yes', 'local-view')]:
            action = actions[base + name]
            self.assertEqual(action.findtext('defaults/allow_any'), 'no')
            self.assertEqual(action.findtext('defaults/allow_inactive'), 'no')
            self.assertEqual(action.findtext('defaults/allow_active'), authorization)
            self.assertEqual([(entry.get('key'), entry.text) for entry in action.findall('annotate')],
                             [('org.freedesktop.policykit.exec.path', '/usr/lib/little-game-hub-host/' + executable)])
        self.assertEqual(builder.POLICY.count('_keep'), 1)
        self.assertNotIn('sudoers', builder.POLICY)


class PublicStatusPipeTests(unittest.TestCase):
    def run_child(self, script):
        original = subprocess.Popen
        self.children = []
        def boundary(argv, **kwargs):
            self.assertEqual(argv, ['/usr/lib/little-game-hub-host/admin', 'status'])
            self.assertEqual(kwargs['env'], public.clean_environment())
            self.assertEqual(kwargs['stdin'], subprocess.DEVNULL)
            self.assertNotIn('shell', kwargs)
            child = original([sys.executable, '-I', '-c', script], **kwargs)
            self.children.append(child)
            return child
        with patch.object(public.subprocess, 'Popen', side_effect=boundary), \
             patch.dict(os.environ, {'NODE_OPTIONS': 'bad', 'PYTHONPATH': 'bad', 'LGH_INSTALLER_TEST_MODE': '1'}):
            return public.run_status()

    def test_real_pipes_fixed_command_and_clean_environment(self):
        response = dict(ok=True, operation='status', output=READY)
        result = self.run_child('import json; print(json.dumps(' + repr(response) + '))')
        self.assertEqual(public.public_output(result), READY)
        self.assertIsNotNone(self.children[0].poll())

    def test_oversized_both_streams_are_bounded_and_child_reaped(self):
        with self.assertRaises(public.Refusal):
            self.run_child('import os,time; os.write(1,b"x"*200000); os.write(2,b"y"*200000); time.sleep(10)')
        self.assertIsNotNone(self.children[0].poll())

    def test_timeout_is_bounded_and_child_reaped(self):
        with patch.object(public, 'TIMEOUT', 0), self.assertRaises(public.Refusal):
            self.run_child('import time; time.sleep(10)')
        self.assertIsNotNone(self.children[0].poll())


if __name__ == '__main__':
    unittest.main()
