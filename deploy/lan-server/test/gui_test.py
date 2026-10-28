"""Headless behavioral tests for the GTK panel, no GTK or privileged calls."""
import copy
import importlib.util
import json
from pathlib import Path
import sys
import os
import tempfile
import subprocess
import unittest
from unittest.mock import patch

PATH = Path(__file__).resolve().parents[1] / 'desktop' / 'gui.py'
spec = importlib.util.spec_from_file_location('lgh_gui', PATH)
gui = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = gui
spec.loader.exec_module(gui)

PREVIEW = dict(operation='install', releaseId='v2', installedReleaseId=None,
               bindAddress='192.168.1.20', interfaceName='enp3s0',
               allowedSubnet='192.168.1.0/24', gateway='192.168.1.1', port=8443,
               serverName='Games', missingPrerequisites=['postgresql'])
READY = ('Database service: active\nApplication service: active\nHTTPS readiness: yes\n'
         'Address: 192.168.1.20\nPort: 8443\nCertificate PIN: sha256/abc123\n')


def reply(op, output='', **extra):
    return dict(ok=True, operation=op, output=output, **extra)


class Fake:
    def __init__(self):
        self.calls = []
        self.responses = {}

    def run(self, op, payload):
        self.calls.append((op, copy.deepcopy(payload)))
        value = self.responses.get(op, reply(op, READY if op == 'status' else ''))
        if isinstance(value, Exception):
            raise value
        value = copy.deepcopy(value)
        if op in ('setup', 'repair', 'start', 'stop', 'restart') or (op == 'preview' and value['preview']['operation'] != 'repair' and value['preview']['installedReleaseId'] is not None):
            status = self.responses.get('status', reply('status', READY))
            if isinstance(status, Exception):
                status = dict(ok=False, operation='status', output='', error=str(status))
            value.setdefault('status', copy.deepcopy(status))
        return value


class ParserTests(unittest.TestCase):
    def test_supported_platform_and_fail_closed_matrix(self):
        self.assertIn('24.04', gui.validate_platform({'ID': 'ubuntu', 'VERSION_ID': '24.04'}, 'x86_64', True, 1000))
        for metadata, machine, systemd, uid in [
            ({'ID': 'debian', 'VERSION_ID': '12'}, 'x86_64', True, 1000),
            ({'ID': 'ubuntu', 'VERSION_ID': '22.04'}, 'x86_64', True, 1000),
            ({'ID': 'ubuntu', 'VERSION_ID': '24.04'}, 'aarch64', True, 1000),
            ({'ID': 'ubuntu', 'VERSION_ID': '24.04'}, 'x86_64', False, 1000),
            ({'ID': 'ubuntu', 'VERSION_ID': '24.04'}, 'x86_64', True, 0),
        ]:
            with self.subTest(metadata=metadata, machine=machine, systemd=systemd, uid=uid), self.assertRaises(gui.HostError):
                gui.validate_platform(metadata, machine, systemd, uid)

    def test_headless_import_does_not_load_gtk(self):
        self.assertNotIn('gi.repository.Gtk', sys.modules)

    def test_readiness_requires_all_three_current_labels(self):
        self.assertEqual(gui.parse_status(READY)['state'], 'ready')
        for line in ('HTTPS readiness: yes\n', 'Database service: active\n', 'Application service: active\n'):
            self.assertNotEqual(gui.parse_status(READY.replace(line, ''))['state'], 'ready')
        self.assertEqual(gui.parse_status('Database service: inactive\nApplication service: inactive')['state'], 'stopped')
        self.assertEqual(gui.parse_status('')['state'], 'unknown')

    def test_duplicate_contradictory_status_never_ready(self):
        self.assertNotEqual(gui.parse_status(READY + 'HTTPS readiness: no\n')['state'], 'ready')

    def test_status_extracts_endpoint_and_pin(self):
        status = gui.parse_status(READY)
        self.assertEqual(status['endpoint'], 'https://192.168.1.20:8443')
        self.assertEqual(status['pin'], 'sha256/abc123')

    def test_validated_preview_is_detached(self):
        value = copy.deepcopy(PREVIEW)
        checked = gui.validate_preview(value)
        value['missingPrerequisites'].clear()
        self.assertEqual(checked['missingPrerequisites'], ['postgresql'])

    def test_preview_fails_closed_for_missing_or_invalid_fields(self):
        for key in PREVIEW:
            value = dict(PREVIEW)
            del value[key]
            with self.subTest(key=key), self.assertRaises(gui.HostError):
                gui.validate_preview(value)
        for changes in ({'operation': 'shell'}, {'bindAddress': '127.0.0.1'},
                        {'allowedSubnet': '10.1.0.0/24'}, {'port': True},
                        {'missingPrerequisites': 'apt'}, {'releaseId': '<bad>\n'},
                        {'interfaceName': ''}):
            with self.subTest(changes=changes), self.assertRaises(gui.HostError):
                gui.validate_preview(dict(PREVIEW, **changes))

    def test_protocol_rejects_invalid_mismatched_and_oversize(self):
        for text in ('bad', '[]', '{}', json.dumps(reply('stop')), json.dumps(reply('status', 'x' * (gui.MAX_OUTPUT + 1)))):
            with self.assertRaises(gui.HostError):
                gui.decode_reply('status', 0, text, '')

    def test_auth_cancel_is_not_a_generic_failure(self):
        with self.assertRaises(gui.AuthCancelled):
            gui.decode_reply('status', 126, '', '')
        with self.assertRaises(gui.HostError):
            gui.decode_reply('status', 127, '', 'Not authorized')

    def test_failure_redacts_pairing_secrets(self):
        with self.assertRaises(gui.HostError) as caught:
            gui.decode_reply('pair', 1, json.dumps(dict(ok=False, operation='pair', output='pair_SECRET', error='pair_OTHER')), '')
        self.assertNotIn('pair_SECRET', str(caught.exception))
        self.assertNotIn('pair_OTHER', str(caught.exception))

    def test_argv_and_payload_are_bounded_and_not_shell(self):
        self.assertEqual(gui.admin_argv('start'), ['/usr/bin/pkexec', '/usr/lib/little-game-hub-host/admin', 'start'])
        for invalid in ('sh', '/tmp/admin', 'start --force', 'uninstall'):
            with self.assertRaises(gui.HostError):
                gui.admin_argv(invalid)
        for name in ('', 'a' * 65, 'a\nb'):
            with self.assertRaises(gui.HostError):
                gui.validate_payload('pair', {'displayName': name})
        self.assertEqual(gui.validate_payload('pair', {'displayName': 'A; $(true)'}), {'displayName': 'A; $(true)'})
        with self.assertRaises(gui.HostError):
            gui.validate_payload('start', {'path': '/tmp'})


class ControllerTests(unittest.TestCase):
    def setUp(self):
        self.backend = Fake()
        self.work = []
        self.ui = []
        self.events = []
        self.c = gui.Controller(self.backend, lambda fn: self.ui.append(fn),
                                lambda: self.events.append(True), launch=self.work.append)

    def finish(self):
        self.work.pop(0)()
        self.ui.pop(0)()

    def preview(self, **changes):
        self.backend.responses['preview'] = reply('preview', preview=dict(PREVIEW, **changes))
        self.assertTrue(self.c.request('preview'))
        self.finish()

    def test_launch_does_nothing(self):
        self.assertEqual(self.backend.calls, [])
        self.assertEqual(self.c.status['state'], 'unknown')
        self.assertIsNone(self.c.preview)

    def test_setup_requires_preview_and_separate_prerequisite_consent(self):
        self.assertFalse(self.c.request('setup', {'allowPrerequisites': True}))
        self.preview()
        self.assertFalse(self.c.request('setup', {'allowPrerequisites': False}))
        self.assertEqual(len(self.backend.calls), 1)
        self.assertTrue(self.c.request('setup', {'allowPrerequisites': True}))
        self.assertIsNone(self.c.preview)
        self.finish()
        self.assertEqual(self.backend.calls[-1], ('setup', {'expectedPreview': PREVIEW, 'allowPrerequisites': True}))
        self.assertEqual([op for op, _ in self.backend.calls], ['preview', 'setup'])
        self.assertEqual(self.c.status['state'], 'ready')

    def test_setup_failed_readback_not_ready_and_no_mutation_retry(self):
        self.preview(missingPrerequisites=[])
        self.backend.responses['status'] = gui.HostError('status failed')
        self.assertTrue(self.c.request('setup', {'allowPrerequisites': False}))
        self.finish()
        self.assertEqual(self.c.status['state'], 'unknown')
        self.assertIsNone(self.c.preview)
        self.assertFalse(self.c.request('setup', {'allowPrerequisites': False}))
        self.backend.responses['status'] = reply('status', READY)
        self.assertTrue(self.c.request('status'))
        self.finish()
        self.assertEqual([op for op, _ in self.backend.calls].count('setup'), 1)

    def test_background_dispatch_and_busy_block_all_reentry(self):
        self.assertTrue(self.c.request('preview'))
        self.assertTrue(self.c.busy)
        self.assertEqual(self.backend.calls, [])
        for op in gui.OPERATIONS:
            self.assertFalse(self.c.request(op))
        self.work.pop(0)()
        self.assertTrue(self.c.busy)
        self.ui.pop(0)()
        self.assertFalse(self.c.busy)

    def test_current_install_cannot_run_setup(self):
        self.preview(operation='current', installedReleaseId='v2', missingPrerequisites=[])
        self.assertTrue(self.c.installed)
        self.assertEqual([op for op, _ in self.backend.calls], ['preview'])
        self.assertFalse(self.c.request('setup', {'allowPrerequisites': False}))

    def test_update_preserves_reviewed_identity_in_payload(self):
        self.preview(operation='update', installedReleaseId='v1', missingPrerequisites=[])
        self.assertTrue(self.c.request('setup', {'allowPrerequisites': False}))
        self.finish()
        self.assertEqual(self.backend.calls[-1][1]['expectedPreview']['installedReleaseId'], 'v1')

    def test_controls_require_install_and_stop_restart_confirm(self):
        self.assertFalse(self.c.request('start'))
        self.preview(operation='current', installedReleaseId='v2', missingPrerequisites=[])
        for op in ('stop', 'restart'):
            self.assertFalse(self.c.request(op))
            self.assertTrue(self.c.request(op, confirmed=True))
            self.finish()
            self.assertEqual(self.backend.calls[-1][0], op)
            self.assertNotIn('status', [call[0] for call in self.backend.calls])

    def test_failed_operation_clears_stale_ready_and_preview(self):
        self.preview(operation='current', installedReleaseId='v2', missingPrerequisites=[])
        self.backend.responses['doctor'] = gui.HostError('bad pair_SECRET')
        self.assertTrue(self.c.request('doctor'))
        self.finish()
        self.assertEqual(self.c.status['state'], 'unknown')
        self.assertIsNone(self.c.preview)
        self.assertNotIn('pair_SECRET', self.c.message)
        self.assertTrue(self.c.request('preview'))

    def test_cancelled_message_and_retry(self):
        self.backend.responses['preview'] = gui.AuthCancelled('cancelled')
        self.c.request('preview')
        self.finish()
        self.assertIn('cancelled', self.c.message.lower())
        self.assertEqual(self.c.status['state'], 'unknown')
        self.assertTrue(self.c.request('preview'))

    def test_pair_secret_only_in_ephemeral_pair_state(self):
        self.preview(operation='current', installedReleaseId='v2', missingPrerequisites=[])
        self.backend.responses['pair'] = reply('pair', '  One-time pairing code: pair_SECRET\nExpires in 10 minutes\n')
        self.assertTrue(self.c.request('pair', {'displayName': 'Phone'}))
        self.finish()
        self.assertIn('pair_SECRET', self.c.pairing['code'])
        self.assertNotIn('pair_SECRET', self.c.details + self.c.message)
        self.c.clear_pairing()
        self.assertIsNone(self.c.pairing)

    def test_logs_redact_pairing_secrets_and_do_not_change_readiness(self):
        self.preview(operation='current', installedReleaseId='v2', missingPrerequisites=[])
        self.backend.responses['logs'] = reply('logs', 'entry pair_SECRET')
        self.c.request('logs')
        self.finish()
        self.assertNotIn('pair_SECRET', self.c.details)
        self.assertEqual(self.c.status['state'], 'ready')

    def test_unrecognized_pair_response_fails_without_persisting(self):
        self.preview(operation='current', installedReleaseId='v2', missingPrerequisites=[])
        self.backend.responses['pair'] = reply('pair', 'pair_SECRET missing label')
        self.c.request('pair', {'displayName': 'Phone'})
        self.finish()
        self.assertIsNone(self.c.pairing)
        self.assertNotIn('pair_SECRET', self.c.message + self.c.details)


class BackendProcessTests(unittest.TestCase):
    """Exercise real pipe handling; replace only the fixed privileged executable."""
    def run_child(self, script, operation='status', payload=None):
        original = subprocess.Popen
        self.spawned = []
        def boundary(argv, **kwargs):
            self.assertEqual(argv, (['/usr/bin/pkexec', '/usr/lib/little-game-hub-host/public-status']
                                    if operation == 'status' else ['/usr/bin/pkexec', '/usr/lib/little-game-hub-host/local-view', operation]
                                    if operation in ('devices', 'pairing-requests') else ['/usr/bin/pkexec', '/usr/lib/little-game-hub-host/device-admin', operation]
                                    if operation == 'pair' else ['/usr/bin/pkexec', '/usr/lib/little-game-hub-host/admin', operation]))
            self.assertNotIn('shell', kwargs)
            for key in ('NODE_OPTIONS', 'PYTHONPATH', 'LGH_INSTALLER_TEST_MODE'):
                self.assertNotIn(key, kwargs['env'])
            process = original([sys.executable, '-I', '-c', script], **kwargs)
            self.spawned.append(process)
            return process
        with patch.object(gui.subprocess, 'Popen', side_effect=boundary), patch.dict(os.environ, {'NODE_OPTIONS': 'bad', 'PYTHONPATH': 'bad', 'LGH_INSTALLER_TEST_MODE': '1'}):
            return gui.AdminBackend().run(operation, {} if payload is None else payload)

    def test_real_process_json_stdin_and_status_response(self):
        script = "import sys,json; assert json.load(sys.stdin)=={}; print(json.dumps(" + repr(reply('status', READY)) + "))"
        self.assertEqual(self.run_child(script)['output'], READY)
        self.assertIsNotNone(self.spawned[0].poll())

    def test_real_process_name_is_json_not_shell(self):
        name = 'Phone; $(not_a_command)'
        script = "import sys,json; assert json.load(sys.stdin)==" + repr({'displayName': name}) + "; print(json.dumps(" + repr(reply('pair', 'code not inspected by backend')) + "))"
        self.assertTrue(self.run_child(script, 'pair', {'displayName': name})['ok'])

    def test_real_process_oversized_output_is_killed_and_reaped(self):
        with self.assertRaisesRegex(gui.HostError, 'limit'):
            self.run_child("import sys,time; sys.stdout.write('x'*300000);sys.stdout.flush();time.sleep(5)")
        self.assertIsNotNone(self.spawned[0].poll())

    def test_real_process_timeout_is_unknown_not_cancelled_install(self):
        with patch.object(gui.time, 'monotonic', side_effect=[0, 10000]):
            with self.assertRaisesRegex(gui.HostError, 'may still be running'):
                self.run_child('import time;time.sleep(5)')
        self.assertIsNotNone(self.spawned[0].poll())

    def test_real_process_cancelled_authorization(self):
        with self.assertRaises(gui.AuthCancelled):
            self.run_child('raise SystemExit(126)')


class MigrationTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.home = Path(self.temp.name)
        self.directory = self.home / '.local/share/applications'
        self.directory.mkdir(parents=True)
        self.target = self.directory / 'little-game-hub-host.desktop'
        self.template = b'[Desktop Entry]\nTerminal=true\n'
        self.patcher = patch.object(gui, '_legacy_template', return_value=self.template)
        self.patcher.start()
        self.addCleanup(self.patcher.stop)

    def test_known_shortcut_only_changes_with_explicit_replace(self):
        self.target.write_bytes(self.template)
        self.assertEqual(gui.launcher_migration(self.home), 'known')
        self.assertTrue(self.target.exists())
        self.assertEqual(gui.launcher_migration(self.home, replace=True), 'replaced')
        self.assertFalse(self.target.exists())
        self.assertEqual(gui.launcher_migration(self.home), 'absent')

    def test_missing_template_is_not_misreported_as_absent_user_launcher(self):
        self.target.write_bytes(self.template)
        with patch.object(gui, '_legacy_template', side_effect=FileNotFoundError('not installed')):
            self.assertEqual(gui.launcher_migration(self.home, replace=True), 'unsafe')
        self.assertTrue(self.target.exists())

    def test_unfamiliar_file_never_removed(self):
        self.target.write_bytes(self.template + b'# personalized\n')
        self.assertEqual(gui.launcher_migration(self.home, replace=True), 'unfamiliar')
        self.assertTrue(self.target.exists())

    def test_linked_writable_or_foreign_shortcuts_are_untouched(self):
        original = self.home / 'original'
        original.write_bytes(self.template)
        self.target.symlink_to(original)
        self.assertEqual(gui.launcher_migration(self.home, replace=True), 'unsafe')
        self.target.unlink()
        os.link(original, self.target)
        self.assertEqual(gui.launcher_migration(self.home, replace=True), 'unsafe')
        self.target.unlink()
        self.target.write_bytes(self.template)
        self.target.chmod(0o666)
        self.assertEqual(gui.launcher_migration(self.home, replace=True), 'unsafe')
        self.assertTrue(self.target.exists())

    def test_symlinked_or_writable_parent_never_traversed(self):
        self.target.write_bytes(self.template)
        self.directory.chmod(0o777)
        self.assertEqual(gui.launcher_migration(self.home, replace=True), 'unsafe')
        self.directory.chmod(0o755)
        self.directory.rename(self.directory.with_name('elsewhere'))
        self.directory.symlink_to('elsewhere', target_is_directory=True)
        self.assertEqual(gui.launcher_migration(self.home, replace=True), 'unsafe')
        self.assertTrue((self.directory.with_name('elsewhere') / self.target.name).exists())


if __name__ == '__main__':
    unittest.main()
