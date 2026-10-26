"""Narrow retained authorization; synthetic seams only, no package/host changes."""
import ast
import importlib.machinery
import importlib.util
import inspect
import io
import json
import os
from pathlib import Path
import stat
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


device = load('scoped_device_admin', ROOT / 'desktop/device-admin')
admin = load('scoped_existing_admin', ROOT / 'desktop/admin')
gui = load('scoped_device_gui', ROOT / 'desktop/gui.py')
builder = load('scoped_device_builder', ROOT / 'make-deb.py')
SNAPSHOT = dict(version=1, observedAt='2026-10-26T00:00:00.000Z', devices=[], truncated=False)
SECRET = 'pair_SYNTHETIC_ONLY'


class ReplacedProcess(BaseException):
    def __init__(self, result=0):
        self.result = result


class DeviceAdminTests(unittest.TestCase):
    def test_exact_fixed_operations_clean_environment_and_no_payload_in_argv(self):
        for operation in ('devices', 'pair'):
            with self.subTest(operation=operation), \
                 patch.object(device.os, 'geteuid', return_value=0), \
                 patch.object(device, 'trusted_executable') as trust, \
                 patch.object(device.os, 'execve', side_effect=ReplacedProcess()) as execute, \
                 patch.dict(os.environ, {'NODE_OPTIONS': SECRET, 'PYTHONPATH': SECRET,
                                         'LGH_TEST_ROOT': '/tmp/host', 'LD_PRELOAD': SECRET}):
                with self.assertRaises(ReplacedProcess):
                    device.main([operation], stdout=io.StringIO())
                self.assertEqual([call.args[0] for call in trust.call_args_list], [device.HELPER, device.ADMIN])
                execute.assert_called_once_with('/usr/lib/little-game-hub-host/admin',
                                                 ['/usr/lib/little-game-hub-host/admin', operation],
                                                 device.clean_environment())
                self.assertNotIn(SECRET, repr(execute.call_args))

    def test_rejects_all_other_operations_options_extra_arguments_and_nonroot(self):
        arguments = [[], ['pair', 'Phone'], ['devices', '--watch'], ['devices', '/etc/shadow'],
                     ['start'], ['stop'], ['restart'], ['setup'], ['repair'], ['status'],
                     ['doctor'], ['logs'], ['preview'], ['uninstall'], ['pairing-requests'],
                     ['pairing-approve'], ['pairing-deny'], ['sh'], ['/bin/sh'],
                     ['devices; start'], ['--help']]
        for args, uid in [(args, 0) for args in arguments] + [(['devices'], 1000), (['pair'], 1000)]:
            output = io.StringIO()
            with self.subTest(args=args, uid=uid), patch.object(device.os, 'geteuid', return_value=uid), \
                 patch.object(device, 'trusted_executable') as trust, patch.object(device.os, 'execve') as execute:
                self.assertEqual(device.main(args, stdout=output), 1)
                trust.assert_not_called()
                execute.assert_not_called()
            reply = json.loads(output.getvalue())
            self.assertEqual(reply['output'], '')
            self.assertEqual(reply['error'], device.UNAVAILABLE)

    def test_unsafe_paths_and_exec_failures_return_no_private_diagnostics(self):
        for location in ('trusted_executable', 'execve'):
            output = io.StringIO()
            with patch.object(device.os, 'geteuid', return_value=0), \
                 patch.object(device, 'trusted_executable', side_effect=OSError(SECRET) if location == 'trusted_executable' else None), \
                 patch.object(device.os, 'execve', side_effect=OSError(SECRET)) as execute:
                self.assertEqual(device.main(['pair'], stdout=output), 1)
                if location == 'trusted_executable':
                    execute.assert_not_called()
            self.assertNotIn(SECRET, output.getvalue())
            self.assertEqual(json.loads(output.getvalue())['error'], device.UNAVAILABLE)

    def test_trust_chain_rejects_foreign_writable_symlink_hardlink_nonexecutable(self):
        target = device.ADMIN
        def info(mode, uid=0, links=1):
            return os.stat_result((mode, 1, 1, links, uid, 0, 100, 0, 0, 0))
        directory = info(stat.S_IFDIR | 0o755)
        executable = info(stat.S_IFREG | 0o755)
        for path in (target, *target.parents):
            bad = ([info(stat.S_IFREG | 0o755, links=2), info(stat.S_IFREG | 0o644)] if path == target else [])
            bad += [info(stat.S_IFDIR | 0o755, uid=1000), info(stat.S_IFDIR | 0o777), info(stat.S_IFLNK | 0o755)]
            for replacement in bad:
                with self.subTest(path=path, replacement=replacement), \
                     patch.object(Path, 'lstat', autospec=True, side_effect=lambda entry: replacement if entry == path else executable if entry == target else directory), \
                     self.assertRaises(device.Refusal):
                    device.trusted_executable(target)
        with patch.object(Path, 'lstat', autospec=True, side_effect=lambda entry: executable if entry == target else directory):
            device.trusted_executable(target)
        for path in (Path('admin'), Path('/usr/../tmp/admin')):
            with self.assertRaises(device.Refusal):
                device.trusted_executable(path)

    def test_wrapper_is_isolated_interpreter_and_no_new_persistent_privilege_mechanism(self):
        source = (ROOT / 'desktop/device-admin').read_text()
        self.assertTrue(source.startswith('#!/usr/bin/python3 -I\n'))
        imports = {node.names[0].name for node in ast.walk(ast.parse(source)) if isinstance(node, ast.Import)}
        self.assertEqual(imports, {'json', 'os', 'stat', 'sys'})
        self.assertNotIn('subprocess', source)
        self.assertNotIn('shell=True', source)
        self.assertNotIn('sudoers', source)
        self.assertEqual(device.OPERATIONS, {'pair', 'devices'})

    def test_packaging_source_includes_device_helper_bytes_hash_identity_and_mode_without_building(self):
        # Static contract only. Do not invoke build_package while the user holds
        # artifact rebuilds; the real package extraction assertions live in
        # deb_package_test.py for the later authorized packaging gate.
        source = inspect.getsource(builder.build_package)
        self.assertIn("(desktop / 'device-admin').read_bytes()", source)
        identity = next(line for line in source.splitlines() if line.strip().startswith('identity ='))
        self.assertIn('device_bytes', identity)
        self.assertIn("(base / 'device-admin').write_bytes(device_bytes)", source)
        self.assertIn("'deviceAdminSha256': hashlib.sha256(device_bytes).hexdigest()", source)
        mode_line = next(line for line in source.splitlines() if line.strip().startswith('for path in (stage /'))
        self.assertIn("base / 'device-admin'", mode_line)
        self.assertIn('path.chmod(0o755)', source)
        self.assertIn("'device-admin'", inspect.getsource(builder.validate_bundle))
        self.assertIn('python3-gi-cairo', source, 'preserve the reviewed Cairo dependency fix')


class DelegatedRequestTests(unittest.TestCase):
    def bridge(self, operation, raw, outcome=None):
        output = io.StringIO()
        calls = []
        def run(argv, **kwargs):
            calls.append((argv, kwargs))
            return outcome or subprocess.CompletedProcess(argv, 0,
                json.dumps(SNAPSHOT) if operation == 'devices' else 'One-time pairing code: ' + SECRET + '\n', '')
        def replace(path, argv, environment):
            self.assertEqual(path, str(device.ADMIN))
            self.assertEqual(environment, admin.clean_environment())
            code = admin.main(argv[1:], stdin=io.BytesIO(raw), stdout=output)
            raise ReplacedProcess(code)
        with patch.object(device.os, 'geteuid', return_value=0), \
             patch.object(device, 'trusted_executable'), patch.object(admin, 'validate_paths'), \
             patch.object(admin, 'run_process', side_effect=run), patch.object(device.os, 'execve', side_effect=replace):
            with self.assertRaises(ReplacedProcess) as replaced:
                device.main([operation], stdout=output)
        return replaced.exception.result, json.loads(output.getvalue()), calls

    def test_devices_is_one_existing_bounded_read_only_call(self):
        code, reply, calls = self.bridge('devices', b'{}')
        self.assertEqual(code, 0)
        self.assertEqual(reply['devices'], SNAPSHOT)
        self.assertEqual(reply['output'], '')
        self.assertEqual(len(calls), 1)
        self.assertEqual(calls[0][0], ['/usr/local/sbin/little-game-hub', 'devices'])
        self.assertEqual(calls[0][1]['timeout'], 12)

    def test_pair_name_remains_one_literal_argument_and_response_only(self):
        name = 'Phone; $(not_a_shell)'
        code, reply, calls = self.bridge('pair', json.dumps({'displayName': name}).encode())
        self.assertEqual(code, 0)
        self.assertEqual(len(calls), 1)
        self.assertEqual(calls[0][0], ['/usr/local/sbin/little-game-hub', 'pair', name])
        self.assertNotIn('shell', calls[0][1])
        self.assertIsNone(calls[0][1]['timeout'])
        self.assertIn(SECRET, reply['output'])

    def test_existing_exact_json_validation_cannot_be_bypassed_by_cached_entrypoint(self):
        for operation, raw in [('devices', b'{"operation":"pair"}'), ('devices', b'{"path":"/etc/shadow"}'),
                               ('devices', b'{"watch":true}'), ('pair', b'{}'),
                               ('pair', b'{"displayName":"Phone","args":["--force"]}'),
                               ('pair', b'{"displayName":"Phone","displayName":"Other"}'),
                               ('pair', b'{"displayName":""}'), ('pair', b'{"displayName":"Phone\\n"}'),
                               ('devices', b'[]'), ('devices', b' ' * (admin.MAX_INPUT + 1))]:
            with self.subTest(operation=operation, raw=raw[:100]):
                code, reply, calls = self.bridge(operation, raw)
                self.assertEqual(code, 1)
                self.assertFalse(reply['ok'])
                self.assertEqual(calls, [])

    def test_failed_pair_is_not_retried_and_private_device_errors_stay_generic(self):
        code, reply, calls = self.bridge('pair', b'{"displayName":"Phone"}',
                                         subprocess.CompletedProcess([], 1, '', 'Pair refused.'))
        self.assertEqual(code, 1)
        self.assertFalse(reply['ok'])
        self.assertEqual(len(calls), 1)
        code, reply, calls = self.bridge('devices', b'{}', subprocess.CompletedProcess([], 1, SECRET, SECRET))
        self.assertEqual(code, 1)
        self.assertEqual(len(calls), 1)
        self.assertNotIn(SECRET, json.dumps(reply))

    def test_cancelled_pair_authorization_clears_ephemeral_code_and_does_not_retry(self):
        calls = []
        class Backend:
            def run(_, operation, payload):
                calls.append((operation, payload))
                raise gui.AuthCancelled('Administrator authorization was cancelled.')
        controller = gui.Controller(Backend(), lambda fn: fn(), lambda: None, launch=lambda fn: fn())
        controller.installed = True
        controller.pairing = {'code': SECRET}
        self.assertTrue(controller.request('pair', {'displayName': 'Phone'}))
        self.assertEqual(calls, [('pair', {'displayName': 'Phone'})])
        self.assertIsNone(controller.pairing)
        self.assertIn('Authorization cancelled', controller.message)
        self.assertNotIn(SECRET, controller.message + controller.details)


if __name__ == '__main__':
    unittest.main()
