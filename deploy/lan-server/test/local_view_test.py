"""Active-local read-only views: synthetic seams, never a package or live host.

An unlocked local desktop user may see the explicitly approved device labels and
pending comparison codes. No pairing proof, credential, arbitrary diagnostics,
caller path or mutation crosses this boundary.
"""
import ast
import copy
import fcntl
from datetime import datetime, timezone
import importlib.machinery
import importlib.util
import inspect
import io
import json
import os
import signal
from pathlib import Path
import stat
import subprocess
import sys
import time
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


view = load('local_view_boundary', ROOT / 'desktop/local-view')
gui = load('local_view_gui', ROOT / 'desktop/gui.py')
builder = load('local_view_builder', ROOT / 'make-deb.py')
NOW = 1800000000.0
stamp = lambda value: datetime.fromtimestamp(value, timezone.utc).isoformat(timespec='milliseconds').replace('+00:00', 'Z')
DEVICE_ROW = dict(name='Phone <b>&', playerName='Alex', paired=True,
                  connectionStatus='connected', connections=2, lastSeenAt=stamp(NOW), lastRequestAt=None)
DEVICES = dict(version=1, observedAt=stamp(NOW), devices=[DEVICE_ROW], truncated=False)
REQUEST_ROW = dict(requestId='11111111-1111-4111-8111-111111111111', displayName='Alex',
                   deviceLabel='Phone <b>&', comparisonCode='004210', expiresAt=stamp(NOW+300))
REQUESTS = dict(schemaVersion=1, observedAt=stamp(NOW), requests=[REQUEST_ROW])
SECRET = 'req_SYNTHETIC_PRIVATE_DO_NOT_EXPOSE'


def response(operation='devices', **changes):
    field, snapshot = ('devices', DEVICES) if operation == 'devices' else ('pairingRequests', REQUESTS)
    result = dict(ok=True, operation=operation, output='', **{field: copy.deepcopy(snapshot)})
    result.update(changes)
    return result


def process_result(operation='devices', **changes):
    return subprocess.CompletedProcess([], 0, json.dumps(response(operation, **changes)).encode(), b'')


class LocalViewBoundaryTests(unittest.TestCase):
    def main(self, args=None, raw=b'{}', result=None, uid=0):
        output = io.StringIO()
        args = ['devices'] if args is None else args
        operation = args[0] if args and args[0] in ('devices', 'pairing-requests') else 'devices'
        with patch.object(view.os, 'geteuid', return_value=uid), \
             patch.object(view, 'trusted_executable') as trust, \
             patch.object(view, 'run_read', return_value=process_result(operation) if result is None else result) as run, \
             patch.object(view.time, 'time', return_value=NOW):
            code = view.main(args, stdin=io.BytesIO(raw), stdout=output)
        return code, json.loads(output.getvalue()), trust, run

    def test_only_two_read_operations_and_exact_reconstructed_snapshots(self):
        self.assertEqual(view.OPERATIONS, {'devices', 'pairing-requests'})
        self.assertEqual(view.HELPER, Path('/usr/lib/little-game-hub-host/local-view'))
        self.assertEqual(view.ADMIN, Path('/usr/lib/little-game-hub-host/admin'))
        for operation in view.OPERATIONS:
            with self.subTest(operation=operation):
                code, reply, trust, run = self.main([operation])
                self.assertEqual(code, 0)
                self.assertEqual(reply, response(operation))
                self.assertEqual([call.args[0] for call in trust.call_args_list], [view.HELPER, view.ADMIN])
                run.assert_called_once_with(operation)
                with patch.object(gui.time, 'time', return_value=NOW):
                    self.assertEqual(gui.decode_reply(operation, code, json.dumps(reply), ''), reply)

    def test_no_mutation_options_paths_extra_arguments_or_nonroot_call(self):
        denied = [[], ['pair'], ['pair', 'Alex'], ['pairing-approve'], ['pairing-deny'], ['start'], ['stop'],
                  ['restart'], ['setup'], ['repair'], ['status'], ['doctor'], ['logs'], ['preview'],
                  ['uninstall'], ['--help'], ['/etc/shadow'], ['devices;pair'], ['devices', '--watch'],
                  ['pairing-requests', '/tmp/fake-config']]
        for args, uid in [(args, 0) for args in denied] + [(['devices'], 1000), (['pairing-requests'], 1000)]:
            with self.subTest(args=args, uid=uid):
                code, reply, trust, run = self.main(args, uid=uid)
                self.assertEqual(code, 1)
                self.assertFalse(reply['ok'])
                self.assertEqual(reply['output'], '')
                self.assertEqual(reply['error'], view.UNAVAILABLE)
                trust.assert_not_called()
                run.assert_not_called()

    def test_stdin_is_empty_or_empty_object_only_and_length_bounded(self):
        for raw in (b'', b'{}', b' \n{}\n'):
            self.assertEqual(self.main(raw=raw)[0], 0)
        for raw in (b'[]', b'null', b'{ }', b'{}{}', b'{"operation":"pair"}',
                    b'{"path":"/etc/shadow"}', b'{"requestId":"x"}', b'x'*17, b' '*17):
            with self.subTest(raw=raw):
                code, reply, trust, run = self.main(raw=raw)
                self.assertEqual(code, 1)
                self.assertEqual(reply['error'], view.UNAVAILABLE)
                trust.assert_not_called()
                run.assert_not_called()

    def test_invalid_argv_or_nonroot_is_rejected_without_reading_stdin(self):
        class Unreadable:
            def read(self, _size):
                raise AssertionError('invalid callers must be rejected before input')
        for args, uid in [(['pair'], 0), (['devices'], 1000)]:
            with patch.object(view.os, 'geteuid', return_value=uid), \
                 patch.object(view, 'run_read') as run:
                self.assertEqual(view.main(args, stdin=Unreadable(), stdout=io.StringIO()), 1)
                run.assert_not_called()

    def test_caller_holding_stdin_open_times_out_and_leaves_no_alarm(self):
        read_fd, write_fd = os.pipe()
        previous = signal.getsignal(signal.SIGALRM)
        try:
            with os.fdopen(read_fd, 'rb') as stream, patch.object(view, 'INPUT_TIMEOUT', 0.05):
                started = time.monotonic()
                with self.assertRaises(view.Refusal):
                    view.read_input(stream)
                self.assertLess(time.monotonic()-started, 1)
            self.assertEqual(signal.getsignal(signal.SIGALRM), previous)
            self.assertEqual(signal.getitimer(signal.ITIMER_REAL), (0.0, 0.0))
        finally:
            os.close(write_fd)

    def test_inherited_blocked_alarm_cannot_disable_input_deadline(self):
        read_fd, write_fd = os.pipe()
        previous_mask = signal.pthread_sigmask(signal.SIG_BLOCK, {signal.SIGALRM})
        try:
            with os.fdopen(read_fd, 'rb') as stream, patch.object(view, 'INPUT_TIMEOUT', 0.05):
                started = time.monotonic()
                with self.assertRaises(view.Refusal):
                    view.read_input(stream)
                self.assertLess(time.monotonic()-started, 1)
            self.assertIn(signal.SIGALRM, signal.pthread_sigmask(signal.SIG_BLOCK, set()))
            self.assertEqual(signal.getitimer(signal.ITIMER_REAL), (0.0, 0.0))
        finally:
            signal.pthread_sigmask(signal.SIG_SETMASK, previous_mask)
            os.close(write_fd)

    def assert_output_deadline(self, *, alarm_blocked=False):
        # This is a valid maximum-count roster, not an oversized-response refusal.
        payload = response()
        payload['devices']['devices'] = [dict(DEVICE_ROW, name='界'*64, playerName='界'*40)
                                         for _ in range(200)]
        with patch.object(view.time, 'time', return_value=NOW):
            reply = view.readonly_reply('devices', subprocess.CompletedProcess(
                [], 0, json.dumps(payload).encode(), b''))
        read_fd, write_fd = os.pipe()
        previous_handler = signal.getsignal(signal.SIGALRM)
        previous_mask = signal.pthread_sigmask(signal.SIG_BLOCK, {signal.SIGALRM} if alarm_blocked else set())
        try:
            capacity = fcntl.fcntl(write_fd, fcntl.F_SETPIPE_SZ, 4096)
            length = len(json.dumps(reply, ensure_ascii=True) + '\n')
            self.assertGreater(length, capacity)
            self.assertLessEqual(length, view.MAX_OUTPUT)
            # No reader drains the other end. write_reply must use unbuffered
            # writes so stream close cannot retry the blocked output after expiry.
            with os.fdopen(write_fd, 'w') as stream, patch.object(view, 'OUTPUT_TIMEOUT', 0.05):
                started = time.monotonic()
                with self.assertRaises(view.Refusal):
                    view.write_reply(stream, reply)
                self.assertLess(time.monotonic()-started, 1)
            self.assertEqual(signal.getsignal(signal.SIGALRM), previous_handler)
            self.assertEqual(signal.getitimer(signal.ITIMER_REAL), (0.0, 0.0))
            self.assertEqual(signal.pthread_sigmask(signal.SIG_BLOCK, set()),
                             previous_mask | ({signal.SIGALRM} if alarm_blocked else set()))
            self.assertTrue(os.read(read_fd, capacity))  # Actual partial pipe write happened.
        finally:
            signal.pthread_sigmask(signal.SIG_SETMASK, previous_mask)
            os.close(read_fd)

    def test_undrained_stdout_pipe_has_output_deadline(self):
        self.assert_output_deadline()

    def test_inherited_blocked_alarm_cannot_disable_output_deadline(self):
        self.assert_output_deadline(alarm_blocked=True)

    def test_main_output_failure_does_not_attempt_a_second_reply(self):
        for args in (['devices'], ['pair']):
            for failure in (view.Refusal(), BrokenPipeError(), ValueError(), TypeError()):
                output = io.StringIO()
                def partial_write(stream, reply):
                    stream.write('{"partial":')
                    raise failure
                with self.subTest(args=args, failure=type(failure).__name__), \
                     patch.object(view.os, 'geteuid', return_value=0), \
                     patch.object(view, 'trusted_executable'), \
                     patch.object(view, 'run_read', return_value=process_result()), \
                     patch.object(view.time, 'time', return_value=NOW), \
                     patch.object(view, 'write_reply', side_effect=partial_write) as write:
                    self.assertEqual(view.main(args, stdin=io.BytesIO(b'{}'), stdout=output), 1)
                write.assert_called_once()
                self.assertEqual(output.getvalue(), '{"partial":')

    def test_internal_read_runner_rejects_mutation_before_spawning(self):
        for operation in ('pair', 'pairing-approve', 'pairing-deny', 'start', '/bin/sh'):
            with patch.object(view.subprocess, 'Popen') as child, self.assertRaises(view.Refusal):
                view.run_read(operation)
            child.assert_not_called()

    def test_failed_child_mismatched_reply_and_arbitrary_output_are_never_forwarded(self):
        bad = [subprocess.CompletedProcess([], 1, SECRET.encode(), SECRET.encode()),
               subprocess.CompletedProcess([], 0, SECRET.encode(), b''),
               subprocess.CompletedProcess([], 0, b'[]', b''),
               subprocess.CompletedProcess([], 0, b'{"ok":true,"ok":true}', b''),
               subprocess.CompletedProcess([], 0, b'\xff', b''),
               subprocess.CompletedProcess([], 0, b'x'*(view.MAX_OUTPUT+1), b''),
               subprocess.CompletedProcess([], 0, json.dumps(response()).encode(), SECRET.encode()),
               process_result(ok=False, error=SECRET), process_result(operation='pair'),
               process_result(output=SECRET), process_result(extra=SECRET)]
        for outcome in bad:
            with self.subTest(outcome=outcome):
                code, reply, _, _ = self.main(result=outcome)
                self.assertEqual(code, 1)
                self.assertEqual(reply, dict(ok=False, operation='devices', output='', error=view.UNAVAILABLE))
                self.assertNotIn(SECRET, json.dumps(reply))
        for exception in (OSError(SECRET), ValueError(SECRET), view.Refusal(SECRET)):
            output = io.StringIO()
            with patch.object(view.os, 'geteuid', return_value=0), \
                 patch.object(view, 'trusted_executable', side_effect=exception), \
                 patch.object(view, 'run_read') as run:
                self.assertEqual(view.main(['devices'], stdin=io.BytesIO(b'{}'), stdout=output), 1)
                run.assert_not_called()
            self.assertNotIn(SECRET, output.getvalue())

    def test_nested_duplicate_keys_are_rejected(self):
        for operation in view.OPERATIONS:
            raw = json.dumps(response(operation)).encode()
            field = b'"name"' if operation == 'devices' else b'"comparisonCode"'
            replacement = b'"name": "' + SECRET.encode() + b'", "name"' if operation == 'devices' else b'"comparisonCode": "000000", "comparisonCode"'
            raw = raw.replace(field, replacement, 1)
            code, reply, _, _ = self.main([operation], result=subprocess.CompletedProcess([], 0, raw, b''))
            self.assertEqual(code, 1)
            self.assertNotIn(SECRET, json.dumps(reply))

    def test_roster_and_request_extra_secret_fields_are_rejected_at_every_level(self):
        for operation, field, rows in [('devices', 'devices', 'devices'), ('pairing-requests', 'pairingRequests', 'requests')]:
            for key in ('requestProof', 'credential', 'credentialHash', 'token', 'sessionId', 'ip', 'path', 'command'):
                for nested in (False, True):
                    payload = response(operation)
                    target = payload[field][rows][0] if nested else payload[field]
                    target[key] = SECRET
                    code, reply, _, _ = self.main([operation], result=subprocess.CompletedProcess([], 0, json.dumps(payload).encode(), b''))
                    self.assertEqual(code, 1, (operation, key, nested))
                    self.assertNotIn(SECRET, json.dumps(reply))

    @patch.object(view.time, "time", lambda: NOW)
    def test_devices_types_limits_presence_invariants_and_text_are_validated(self):
        invalid = [{'devices': [DEVICE_ROW]*201}, {'devices': None}, {'version': True}, {'truncated': 0},
                   {'observedAt': 'not-a-time'}, {'observedAt': '2026-02-30T00:00:00.000Z'}, {'observedAt': stamp(NOW+6)}]
        for change in invalid:
            with self.subTest(change=change), self.assertRaises(Exception):
                view.validate_devices(dict(copy.deepcopy(DEVICES), **change))
        for change in ({'connections': True}, {'connections': -1}, {'connections': 0}, {'paired': False},
                       {'name': ''}, {'playerName': 'x'*41}, {'name': 'x'*65}, {'connectionStatus': 'online'}):
            payload = copy.deepcopy(DEVICES); payload['devices'][0].update(change)
            with self.subTest(change=change), self.assertRaises(Exception):
                view.validate_devices(payload)
        payload = copy.deepcopy(DEVICES); payload['devices'][0]['name'] = '<b>Phone</b>\n\u202e\ud800'
        parsed = view.validate_devices(payload)
        self.assertEqual(parsed['devices'][0]['name'], '<b>Phone</b>\ufffd\ufffd\ufffd')
        payload['devices'][0]['name'] = 'changed'
        self.assertNotEqual(parsed['devices'][0]['name'], 'changed')

    def test_pending_request_identity_expiry_and_unicode_are_strict(self):
        with patch.object(view.time, 'time', return_value=NOW):
            for change in ({'requests': [REQUEST_ROW]*65}, {'requests': [REQUEST_ROW, REQUEST_ROW]},
                           {'schemaVersion': True}, {'observedAt': stamp(NOW+6)}):
                with self.subTest(change=change), self.assertRaises(Exception):
                    view.parse_pairing_requests(dict(copy.deepcopy(REQUESTS), **change))
            for change in ({'comparisonCode': 4210}, {'comparisonCode': '4210'}, {'requestId': 'not-uuid'},
                           {'displayName': 'Alex\u202e'}, {'deviceLabel': ' Phone'}, {'displayName': 'Ａlex'},
                           {'expiresAt': stamp(NOW)}, {'expiresAt': stamp(NOW+306)}):
                payload = copy.deepcopy(REQUESTS); payload['requests'][0].update(change)
                with self.subTest(change=change), self.assertRaises(Exception):
                    view.parse_pairing_requests(payload)

    def test_pending_output_is_detached_and_never_reuses_nested_input(self):
        source = copy.deepcopy(REQUESTS)
        with patch.object(view.time, 'time', return_value=NOW):
            parsed = view.parse_pairing_requests(source)
        source['requests'][0]['displayName'] = 'Changed'
        source['requests'].clear()
        self.assertEqual(parsed, REQUESTS)

    def test_trust_chain_refuses_writable_foreign_linked_or_nonexecutable_paths(self):
        target = view.ADMIN
        def info(mode, uid=0, links=1):
            return os.stat_result((mode, 1, 1, links, uid, 0, 100, 0, 0, 0))
        directory = info(stat.S_IFDIR | 0o755); executable = info(stat.S_IFREG | 0o755)
        for path in (target, *target.parents):
            bad = [info(stat.S_IFLNK | 0o755), info(stat.S_IFDIR | 0o777), info(stat.S_IFDIR | 0o755, uid=1000)]
            if path == target:
                bad += [info(stat.S_IFREG | 0o755, links=2), info(stat.S_IFREG | 0o644)]
            for replacement in bad:
                with self.subTest(path=path, replacement=replacement), \
                     patch.object(Path, 'lstat', autospec=True, side_effect=lambda entry: replacement if entry == path else executable if entry == target else directory), \
                     self.assertRaises(view.Refusal):
                    view.trusted_executable(target)
        for target in (Path('admin'), Path('/usr/../tmp/admin')):
            with self.assertRaises(view.Refusal):
                view.trusted_executable(target)


class LocalViewPolicyAndPackagingTests(unittest.TestCase):
    def test_gui_routes_only_reads_to_local_view_and_preserves_protected_actions(self):
        for operation in gui.OPERATIONS:
            expected = (['/usr/bin/pkexec', '/usr/lib/little-game-hub-host/public-status'] if operation == 'status'
                        else ['/usr/bin/pkexec', '/usr/lib/little-game-hub-host/local-view', operation] if operation in view.OPERATIONS
                        else ['/usr/bin/pkexec', '/usr/lib/little-game-hub-host/device-admin', operation] if operation == 'pair'
                        else ['/usr/bin/pkexec', '/usr/lib/little-game-hub-host/admin', operation])
            self.assertEqual(gui.admin_argv(operation), expected, operation)
        self.assertNotIn('devices', (ROOT/'desktop/public-status').read_text())
        self.assertNotIn('pairing-requests', (ROOT/'desktop/public-status').read_text())

    def test_exact_policy_fixed_paths_and_active_local_scope(self):
        actions = {a.get('id'): a for a in ET.fromstring(builder.POLICY).findall('action')}
        prefix = 'com.fantasticsquirrel.little-game-hub-host.'
        expected = {'manage': ('auth_admin', 'admin'), 'status': ('yes', 'public-status'),
                    'devices': ('auth_admin_keep', 'device-admin'), 'local-view': ('yes', 'local-view')}
        self.assertEqual(set(actions), {prefix+n for n in expected})
        for name, (authorization, executable) in expected.items():
            action = actions[prefix+name]
            self.assertEqual(action.findtext('defaults/allow_any'), 'no')
            self.assertEqual(action.findtext('defaults/allow_inactive'), 'no')
            self.assertEqual(action.findtext('defaults/allow_active'), authorization)
            self.assertEqual([(a.get('key'), a.text) for a in action.findall('annotate')],
                             [('org.freedesktop.policykit.exec.path', '/usr/lib/little-game-hub-host/'+executable)])
        self.assertEqual(builder.POLICY.count('_keep'), 1)
        self.assertNotIn('sudoers', builder.POLICY)

    def test_package_identity_provenance_mode_and_validation_include_helper_without_building(self):
        source = inspect.getsource(builder.build_package)
        self.assertIn("(desktop / 'local-view').read_bytes()", source)
        read_line = next(line for line in source.splitlines() if "(desktop / 'local-view').read_bytes()" in line)
        variable = read_line.strip().split(' = ', 1)[0]
        identity = next(line for line in source.splitlines() if line.strip().startswith('identity ='))
        self.assertIn(variable, identity)
        self.assertIn(f"(base / 'local-view').write_bytes({variable})", source)
        self.assertIn(f"'localViewSha256': hashlib.sha256({variable}).hexdigest()", source)
        mode_line = next(line for line in source.splitlines() if line.strip().startswith('for path in (stage /'))
        self.assertIn("base / 'local-view'", mode_line)
        self.assertIn("'local-view'", inspect.getsource(builder.validate_bundle))
        self.assertTrue((ROOT/'desktop/local-view').read_text().startswith('#!/usr/bin/python3 -I\n'))
        ast.parse((ROOT/'desktop/local-view').read_text())


class LocalViewPipeTests(unittest.TestCase):
    def run_child(self, script, operation='devices'):
        original = subprocess.Popen
        self.children = []
        def boundary(argv, **kwargs):
            self.assertEqual(argv, ['/usr/lib/little-game-hub-host/admin', operation])
            self.assertEqual(kwargs['env'], view.clean_environment())
            self.assertEqual(kwargs['stdin'], subprocess.DEVNULL)
            self.assertTrue(kwargs['close_fds'])
            self.assertTrue(kwargs['start_new_session'])
            self.assertEqual(kwargs['cwd'], '/')
            self.assertNotIn('shell', kwargs)
            child = original([sys.executable, '-I', '-c', script], **kwargs)
            self.children.append(child)
            return child
        with patch.object(view.subprocess, 'Popen', side_effect=boundary), \
             patch.dict(os.environ, {'NODE_OPTIONS': SECRET, 'PYTHONPATH': SECRET, 'LGH_INSTALLER_TEST_MODE': '1'}):
            return view.run_read(operation)

    def test_fixed_commands_clean_environment_real_pipes_and_no_inherited_fd(self):
        read_fd, write_fd = os.pipe()
        try:
            inherited_fd = fcntl.fcntl(read_fd, fcntl.F_DUPFD, 200)
            os.set_inheritable(inherited_fd, True)
            for operation in view.OPERATIONS:
                script = ('import os,json\n'
                          f'assert not os.path.exists("/proc/self/fd/{inherited_fd}")\n'
                          'assert not any(k in os.environ for k in ("NODE_OPTIONS","PYTHONPATH","LGH_INSTALLER_TEST_MODE"))\n'
                          'print(json.dumps(' + repr(response(operation)) + '))')
                result = self.run_child(script, operation)
                with patch.object(view.time, 'time', return_value=NOW):
                    self.assertEqual(view.readonly_reply(operation, result), response(operation))
                self.assertIsNotNone(self.children[0].poll())
        finally:
            os.close(inherited_fd); os.close(read_fd); os.close(write_fd)

    def test_oversized_combined_output_is_bounded_and_child_reaped(self):
        amount = view.MAX_OUTPUT//2+1
        with self.assertRaises(view.Refusal):
            self.run_child(f'import os,time; os.write(1,b"x"*{amount}); os.write(2,b"y"*{amount}); time.sleep(10)')
        self.assertIsNotNone(self.children[0].poll())

    def test_timeout_is_bounded_and_child_reaped(self):
        with patch.object(view, 'TIMEOUT', 0.05), self.assertRaises(view.Refusal):
            self.run_child('import time; time.sleep(10)')
        self.assertIsNotNone(self.children[0].poll())


if __name__ == '__main__':
    unittest.main()
