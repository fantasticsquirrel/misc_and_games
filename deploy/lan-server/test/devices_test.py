"""Private device snapshot boundaries; synthetic data, no live host operations."""
import copy
from datetime import datetime, timezone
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
    result = importlib.util.module_from_spec(spec)
    loader.exec_module(result)
    return result


admin = load('devices_admin', ROOT / 'desktop/admin')
gui = load('devices_gui', ROOT / 'desktop/gui.py')
NOW = 1760000000.0
STAMP = datetime.fromtimestamp(NOW, timezone.utc).isoformat(timespec='milliseconds').replace('+00:00', 'Z')
ROW = dict(name='<b>Phone & "tablet"</b>', playerName='Alex', paired=True,
           connectionStatus='connected', connections=2, lastSeenAt=STAMP, lastRequestAt=None)
SNAPSHOT = dict(version=1, observedAt=STAMP, devices=[ROW], truncated=False)


class DevicesParserTests(unittest.TestCase):
    def test_exact_schema_no_credentials_or_ids_allowed(self):
        for parser in (admin.validate_devices, gui.parse_devices):
            for key in ('credential', 'credential_hash', 'deviceId', 'token', 'ip', 'sessionId'):
                data = copy.deepcopy(SNAPSHOT)
                data['devices'][0][key] = 'SECRET'
                with self.subTest(parser=parser.__name__, key=key), self.assertRaises(Exception):
                    parser(data)
            data = copy.deepcopy(SNAPSHOT)
            data['rootPath'] = '/tmp/forged'
            with self.assertRaises(Exception):
                parser(data)

    def test_forged_names_are_plain_text_controls_defanged(self):
        for parser in (admin.validate_devices, gui.parse_devices):
            data = copy.deepcopy(SNAPSHOT)
            data['devices'][0]['name'] = '<b>Online</b>\n\u202e\ud800phone'
            row = parser(data)['devices'][0]
            self.assertEqual(row['name'], '<b>Online</b>\ufffd\ufffd\ufffdphone')
            self.assertEqual(row['connections'], 2)
            self.assertTrue(row['paired'])
        source = (ROOT / 'desktop/gui.py').read_text()
        self.assertIn('Gtk.TreeViewColumn(title, renderer, text=index)', source)
        self.assertNotIn('markup=index', source)

    def test_revoked_and_multiple_connections_invariants(self):
        for changes in ({'paired': False}, {'connections': 0}, {'connections': True},
                        {'connectionStatus': 'disconnected'}, {'connections': -1},
                        {'connectionStatus': 'recently-active', 'connections': 0}):
            data = copy.deepcopy(SNAPSHOT)
            data['devices'][0].update(changes)
            for parser in (admin.validate_devices, gui.parse_devices):
                with self.subTest(changes=changes), self.assertRaises(Exception):
                    parser(copy.deepcopy(data))
        data = copy.deepcopy(SNAPSHOT)
        data['devices'][0].update(paired=False, connections=0, connectionStatus='disconnected')
        self.assertFalse(gui.parse_devices(data)['devices'][0]['paired'])

    def test_malformed_or_huge_roster_never_becomes_empty_success(self):
        for changes in ({'devices': None}, {'devices': [ROW] * 201}, {'truncated': 1},
                        {'version': True}, {'version': 2}, {'observedAt': 'bad'},
                        {'observedAt': '2026-02-30T12:00:00.000Z'}):
            for parser in (admin.validate_devices, gui.parse_devices):
                with self.subTest(changes=changes), self.assertRaises(Exception):
                    parser(dict(SNAPSHOT, **changes))
        for name in ('', 'x' * 65):
            data = copy.deepcopy(SNAPSHOT)
            data['devices'][0]['name'] = name
            with self.assertRaises(gui.HostError):
                gui.parse_devices(data)

    def test_future_snapshot_rejected_and_copy_is_detached(self):
        with patch.object(gui.time, 'time', return_value=NOW - 6), self.assertRaises(gui.HostError):
            gui.parse_devices(copy.deepcopy(SNAPSHOT))
        data = copy.deepcopy(SNAPSHOT)
        parsed = gui.parse_devices(data)
        data['devices'][0]['name'] = 'changed'
        self.assertEqual(parsed['devices'][0]['name'], ROW['name'])

    def test_stale_snapshot_is_unknown_never_current_online_or_offline(self):
        summary, rows = gui.device_view(SNAPSHOT, 100, now=NOW + 2, monotonic_now=102)
        self.assertIn('2 WebSockets', rows[0][3])
        self.assertIn('paired', summary)
        for now, monotonic_now in ((NOW + 31, 131), (NOW - 100, 131)):
            summary, rows = gui.device_view(SNAPSHOT, 100, now=now, monotonic_now=monotonic_now)
            self.assertIn('Out of date', summary)
            self.assertIn('unknown', rows[0][3])
            self.assertNotIn('Live connection', rows[0][3])
            self.assertNotIn('offline', rows[0][3])

    def test_http_activity_is_recent_not_live_and_expires_independently(self):
        data = copy.deepcopy(SNAPSHOT)
        data['devices'][0].update(connectionStatus='recently-active', connections=0, lastRequestAt=STAMP)
        data['observedAt'] = datetime.fromtimestamp(NOW + 20, timezone.utc).isoformat(timespec='milliseconds').replace('+00:00', 'Z')
        gui.parse_devices(data)
        summary, rows = gui.device_view(data, 100, now=NOW + 21, monotonic_now=101)
        self.assertIn('Recently active (HTTPS', rows[0][3])
        self.assertIn('0 live-connected', summary)
        summary, rows = gui.device_view(data, 100, now=NOW + 31, monotonic_now=111)
        self.assertIn('No recent activity observed', rows[0][3])
        self.assertIn('0 recently active', summary)

    def test_empty_truncated_and_unavailable_are_distinct(self):
        summary, rows = gui.device_view(dict(SNAPSHOT, devices=[]), 100, now=NOW, monotonic_now=100)
        self.assertIn('No paired or revoked devices', summary)
        self.assertEqual(rows, [])
        summary, _ = gui.device_view(dict(SNAPSHOT, truncated=True), 100, now=NOW, monotonic_now=100)
        self.assertIn('limited list', summary)
        summary, rows = gui.device_view(None, 0)
        self.assertIn('unknown', summary)
        self.assertNotIn('No paired', summary)


class DevicesAuthorizationTests(unittest.TestCase):
    def handle(self, result=None, request=None):
        self.calls = []
        def runner(argv, **kwargs):
            self.calls.append((argv, kwargs))
            if isinstance(result, Exception):
                raise result
            return result or subprocess.CompletedProcess(argv, 0, json.dumps(SNAPSHOT), '')
        with patch.object(admin.os, 'geteuid', return_value=0), patch.object(admin, 'validate_paths'):
            return admin.handle('devices', {} if request is None else request, runner=runner)

    def test_devices_uses_scoped_device_action_not_public_status(self):
        self.assertEqual(gui.admin_argv('devices'), ['/usr/bin/pkexec', '/usr/lib/little-game-hub-host/device-admin', 'devices'])
        self.assertEqual(gui.admin_argv('status'), ['/usr/bin/pkexec', '/usr/lib/little-game-hub-host/public-status'])
        result = self.handle()
        self.assertTrue(result['ok'])
        self.assertEqual(result['output'], '')
        self.assertEqual(result['devices'], SNAPSHOT)
        self.assertEqual(self.calls[0][0], ['/usr/local/sbin/little-game-hub', 'devices'])
        self.assertEqual(self.calls[0][1]['timeout'], 12)
        self.assertEqual(len(self.calls), 1)
        self.assertNotIn('status', result)
        source = (ROOT / 'desktop/public-status').read_text()
        self.assertNotIn('devices', source)

    def test_no_caller_options_paths_or_nonroot_child(self):
        for request in ({'socket': '/tmp/fake'}, {'command': 'logs'}, {'watch': True}, {'path': '/etc/shadow'}):
            result = self.handle(request=request)
            self.assertFalse(result['ok'])
            self.assertEqual(self.calls, [])
        with patch.object(admin.os, 'geteuid', return_value=1000), patch.object(admin, 'run_process') as runner:
            result = admin.handle('devices', {})
            self.assertFalse(result['ok'])
            runner.assert_not_called()

    def test_error_timeout_stderr_and_oversize_disclose_no_raw_payload(self):
        for result in (subprocess.CompletedProcess([], 1, 'PRIVATE_ROSTER', 'PRIVATE_ERROR'),
                       subprocess.CompletedProcess([], 0, json.dumps(SNAPSHOT), 'PRIVATE_ERROR'),
                       subprocess.CompletedProcess([], 0, 'PRIVATE_ROSTER' * 4000, ''),
                       subprocess.TimeoutExpired(['devices'], 12, output=b'PRIVATE_ROSTER', stderr=b'PRIVATE_ERROR')):
            response = self.handle(result)
            self.assertFalse(response['ok'])
            self.assertNotIn('devices', response)
            self.assertEqual(response['output'], '')
            self.assertNotIn('PRIVATE_', json.dumps(response))

    def test_extra_fields_duplicate_keys_and_malformed_json_fail_closed(self):
        for raw in ('{}', '[]', 'null', json.dumps(dict(SNAPSHOT, secret='PRIVATE')),
                    '{"version":1,"version":1}', json.dumps(SNAPSHOT).replace('"version": 1', '"version": NaN')):
            result = self.handle(subprocess.CompletedProcess([], 0, raw, ''))
            self.assertFalse(result['ok'])
            self.assertEqual(result['output'], '')
            self.assertNotIn('devices', result)

    def test_manager_has_readonly_lock_fixed_service_user_cli_no_config(self):
        source = (ROOT / 'Install').read_text()
        self.assertIn('preview|status|doctor|devices|pairing-requests|logs) flock -n -s', source)
        start = source.index('devices_command() {')
        function = source[start:source.index('\n}\n', start) + 3]
        self.assertIn('(($# == 0))', function)
        self.assertIn('run_as_app timeout', function)
        self.assertIn('"$CURRENT_LINK/server/dist/src/device-status-cli.js"', function)
        self.assertNotIn('--config', function)
        self.assertNotIn('readiness_check', function)
        unit = (ROOT / 'little-game-hub.service.in').read_text()
        self.assertIn('RuntimeDirectory=little-game-hub-app\nRuntimeDirectoryMode=0700', unit)
        self.assertIn('User=@@SERVICE_USER@@', unit)


class DevicesControllerTests(unittest.TestCase):
    def setUp(self):
        self.calls = []
        self.result = dict(ok=True, operation='devices', output='', devices=SNAPSHOT)
        outer = self
        class Backend:
            def run(self, operation, payload):
                outer.calls.append((operation, payload))
                if isinstance(outer.result, Exception):
                    raise outer.result
                return outer.result
        self.controller = gui.Controller(Backend(), lambda fn: fn(), lambda: None, launch=lambda fn: fn())
        self.controller.installed = True

    def test_manual_only_and_single_request_no_polling(self):
        self.assertEqual(self.calls, [])
        self.assertTrue(self.controller.request('devices'))
        self.assertEqual(self.calls, [('devices', {})])
        self.assertIsNotNone(self.controller.devices)
        for _ in range(3):
            gui.device_view(self.controller.devices, self.controller.devices_received_at)
        self.assertEqual(len(self.calls), 1)

    def test_cancel_failure_empty_and_retry(self):
        self.controller.request('devices')
        for error in (gui.AuthCancelled('cancelled'), gui.HostError('PRIVATE_ERROR'), TimeoutError()):
            self.result = error
            self.controller.request('devices')
            self.assertIsNone(self.controller.devices)
            self.assertIn('unknown', self.controller.devices_message)
            self.assertNotIn('PRIVATE_ERROR', self.controller.message)
        self.result = dict(ok=True, operation='devices', output='', devices=dict(SNAPSHOT, devices=[]))
        self.controller.request('devices')
        self.assertEqual(self.controller.devices['devices'], [])

    def test_missing_setup_and_busy_do_not_prompt(self):
        self.controller.installed = False
        self.assertFalse(self.controller.request('devices'))
        self.controller.installed = True
        self.controller.busy = True
        self.assertFalse(self.controller.request('devices'))
        self.assertEqual(self.calls, [])


if __name__ == '__main__':
    unittest.main()
