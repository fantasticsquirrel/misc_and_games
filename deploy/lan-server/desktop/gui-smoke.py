#!/usr/bin/python3
"""Real GTK3 widget smoke. Explicit fake boundary; never invokes pkexec.

Run: xvfb-run -a /usr/bin/python3 -I deploy/lan-server/desktop/gui-smoke.py
Optional: --screenshot-dir /absolute/writable/directory
Screenshots contain synthetic test codes only, never real host credentials.
"""
import argparse
import copy
from datetime import datetime, timedelta, timezone
import importlib.util
from pathlib import Path
import sys
import threading
import time
import unittest
from unittest.mock import patch

import gi
gi.require_version('Gtk', '3.0')
from gi.repository import Gtk, GLib, Gdk

parser = argparse.ArgumentParser()
parser.add_argument('--screenshot-dir', type=Path)
options, remaining = parser.parse_known_args()
sys.argv = [sys.argv[0], *remaining]
spec = importlib.util.spec_from_file_location('lgh_gui_smoke', Path(__file__).with_name('gui.py'))
gui = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gui)
PREVIEW = dict(operation='install', releaseId='2026.10.24-test', installedReleaseId=None,
               bindAddress='192.168.50.20', interfaceName='enp3s0',
               allowedSubnet='192.168.50.0/24', gateway='192.168.50.1', port=8443,
               serverName='Little Game Hub', missingPrerequisites=['postgresql', 'openssl'])
PAIR_CODE = 'pair_' + 'S' * 43
PAIR_PIN = 'sha256/' + 'A' * 43 + '='
READY = ('Database service: active\nApplication service: active\nHTTPS readiness: yes\n'
         'Address: 192.168.50.20\nPort: 8443\nCertificate PIN: sha256/EXAMPLE-TEST-PIN\n')


def pump_until(predicate, timeout=5):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        while Gtk.events_pending():
            Gtk.main_iteration_do(False)
        if predicate():
            return
        time.sleep(0.01)
    raise AssertionError('Timed out waiting for native GTK state')


class FakeAdmin:
    def __init__(self):
        self.calls = []
        self.preview = copy.deepcopy(PREVIEW)
        self.output = READY
        self.failure = None
        self.gate = None
        self.threads = []
        self.device_rows = None

    def run(self, op, payload):
        self.calls.append((op, copy.deepcopy(payload)))
        self.threads.append(threading.get_ident())
        if self.gate:
            if not self.gate.wait(5):
                raise gui.HostError('Test gate expired')
        if self.failure:
            raise self.failure
        result = dict(ok=True, operation=op, output='')
        if op == 'preview':
            result['preview'] = copy.deepcopy(self.preview)
        elif op == 'status':
            result['output'] = self.output
        elif op in ('doctor', 'logs'):
            result['output'] = '<b>literal diagnostic</b> pair_SYNTHETIC_HIDDEN'
        elif op == 'devices':
            stamp = datetime.now(timezone.utc).isoformat(timespec='milliseconds').replace('+00:00', 'Z')
            rows = [dict(name='<b>Tablet & Phone</b>', playerName='Alex', paired=True,
                         connectionStatus='recently-active', connections=0, lastSeenAt=stamp, lastRequestAt=stamp),
                    dict(name='Second phone', playerName='Sam', paired=True,
                         connectionStatus='disconnected', connections=0, lastSeenAt=stamp, lastRequestAt=None)]
            result['devices'] = dict(version=1, observedAt=stamp, truncated=False,
                                     devices=rows if self.device_rows is None else self.device_rows)
        elif op == 'pair':
            expires = (datetime.now(timezone.utc) + timedelta(seconds=30)).isoformat()
            result['output'] = (f'  Server address: 192.168.50.20\n  Port: 8443\n  Certificate PIN: {PAIR_PIN}\n'
                                f'  One-time pairing code: {PAIR_CODE}\nThe code expires at {expires} and is redeemed over pinned HTTPS.')
        if op in ('setup', 'repair', 'start', 'stop', 'restart') or (op == 'preview' and self.preview['operation'] != 'repair' and self.preview['installedReleaseId'] is not None):
            result['status'] = dict(ok=True, operation='status', output=self.output)
        return result


class WidgetSmoke(unittest.TestCase):
    def setUp(self):
        self.backend = FakeAdmin()
        self.migration_patcher = patch.object(gui, 'launcher_migration', return_value='absent')
        self.migration = self.migration_patcher.start()
        self.window = gui.make_window(self.backend)
        pump_until(lambda: self.window.get_mapped())

    def tearDown(self):
        if self.backend.gate:
            self.backend.gate.set()
        pump_until(lambda: not self.window.controller.busy)
        self.window.dismiss_pairing()
        self.window.destroy()
        self.migration_patcher.stop()
        while Gtk.events_pending():
            Gtk.main_iteration_do(False)

    def click(self, button):
        self.assertTrue(button.get_sensitive())
        button.clicked()
        pump_until(lambda: not self.window.controller.busy)

    def current(self):
        self.backend.preview.update(operation='current', installedReleaseId=PREVIEW['releaseId'], missingPrerequisites=[])
        self.click(self.window.check_button)
        self.assertEqual(self.window.controller.status['state'], 'ready')

    def capture(self, name):
        if options.screenshot_dir:
            options.screenshot_dir.mkdir(parents=True, exist_ok=True)
            # GTK schedules layout/paint on the next frame clock, after the
            # controller callback. Drain real frames before reading pixels.
            frame_deadline = time.monotonic() + 0.2
            pump_until(lambda: time.monotonic() >= frame_deadline)
            native = self.window.get_window()
            size = self.window.get_allocation()
            pixbuf = Gdk.pixbuf_get_from_window(native, 0, 0, size.width, size.height)
            self.assertIsNotNone(pixbuf)
            path = options.screenshot_dir / f'{name}.png'
            pixbuf.savev(str(path), 'png', [], [])
            print('SCREENSHOT', path)

    def respond(self, title, response, entry_text=None):
        def callback():
            for widget in Gtk.Window.list_toplevels():
                if isinstance(widget, Gtk.Dialog) and widget.get_visible() and widget.get_title() == title:
                    if entry_text is not None:
                        for child in widget.get_content_area().get_children():
                            if isinstance(child, Gtk.Entry):
                                child.set_text(entry_text)
                    widget.response(response)
                    return False
            return True
        GLib.timeout_add(20, callback)

    def repair_preview(self, stopped=False):
        self.backend.preview = dict(PREVIEW, operation='repair', releaseId='0.1.14-1111111111111111',
                                    installedReleaseId='0.1.14-ae087c077ef8d0b8', missingPrerequisites=[],
                                    repair=dict(sourceRevision='d436cbf3137cc786ca12f1aa7be68136ba9c7dd1',
                                                hostFingerprint='a' * 64, inputFingerprint='b' * 64,
                                                certificatePin='sha256/' + 'A' * 43 + '=',
                                                applicationService='inactive',
                                                databaseService='inactive' if stopped else 'active'))
        self.click(self.window.check_button)
        self.assertIsNotNone(self.window.controller.preview)
        self.assertFalse(self.window.controls.get_visible())
        self.assertFalse(self.window.refresh_button.get_sensitive())
        self.assertFalse(self.window.buttons['doctor'].get_sensitive())
        self.assertFalse(self.window.buttons['logs'].get_sensitive())
        self.assertEqual([op for op, _ in self.backend.calls], ['preview'])
        self.assertTrue(self.window.repair_button.get_visible())
        self.assertTrue(self.window.repair_button.get_sensitive())
        self.assertFalse(self.window.setup_button.get_visible())
        self.assertFalse(self.window.allow_prerequisites.get_visible())

    def test_repair_review_default_cancel_real_confirmation_and_readback(self):
        self.repair_preview()
        text = self.window.review_text.get_text()
        for word in ('original computer', 'database', 'TLS', 'hash', 'backups', 'new', 'cannot cryptographically prove'):
            self.assertIn(word, text)
        self.assertIn('Database: active', text)
        self.assertIn('Application: inactive', text)
        self.capture('06-repair-review')
        observed = []
        def cancel_default():
            for dialog in Gtk.Window.list_toplevels():
                if isinstance(dialog, Gtk.MessageDialog) and dialog.get_visible() and dialog.get_title() == 'Repair this existing host?':
                    observed.append((dialog.get_default_widget() is dialog.get_widget_for_response(Gtk.ResponseType.CANCEL),
                                     dialog.get_property('secondary-text')))
                    dialog.response(Gtk.ResponseType.CANCEL)
                    return False
            return True
        GLib.timeout_add(20, cancel_default)
        self.click(self.window.repair_button)
        self.assertEqual(len(observed), 1)
        self.assertTrue(observed[0][0], 'Cancel must be the real native dialog default')
        for word in ('original computer', 'database', 'TLS', 'hash', 'backups', 'new', 'cannot cryptographically prove'):
            self.assertIn(word, observed[0][1])
        self.assertEqual([op for op, _ in self.backend.calls], ['preview'])
        self.assertIsNotNone(self.window.controller.preview)
        self.respond('Repair this existing host?', Gtk.ResponseType.OK)
        self.backend.output = READY.replace('sha256/EXAMPLE-TEST-PIN', 'sha256/' + 'A' * 43 + '=')
        self.click(self.window.repair_button)
        self.assertEqual([op for op, _ in self.backend.calls], ['preview', 'repair'])
        request = self.backend.calls[1][1]
        self.assertEqual(request, dict(expectedPreview=self.backend.preview,
                         acknowledgement='I_ACKNOWLEDGE_REPAIR_ON_ORIGINAL_HOST_PRESERVING_EXISTING_DATA_AND_IDENTITIES'))
        self.assertTrue(self.window.controls.get_visible())
        self.assertIn('Ready', self.window.state_label.get_text())

    def test_stopped_repair_preview_and_error_rendering_stay_not_ready(self):
        self.repair_preview(stopped=True)
        self.assertIn('Database: inactive', self.window.review_text.get_text())
        self.assertNotEqual(self.window.state_label.get_text(), 'Stopped')
        self.assertFalse(self.window.endpoint_label.get_visible())
        self.assertFalse(self.window.pin_label.get_visible())
        self.backend.failure = gui.HostError('Repair refused', details='Offline snapshot could not be verified. pair_SYNTHETIC_REPAIR_SECRET')
        self.respond('Repair this existing host?', Gtk.ResponseType.OK)
        self.click(self.window.repair_button)
        self.assertEqual([op for op, _ in self.backend.calls], ['preview', 'repair'])
        self.assertFalse(self.window.controls.get_visible())
        self.assertFalse(self.window.review.get_visible())
        self.assertEqual(self.window.controller.status['state'], 'unknown')
        buffer = self.window.details.get_buffer()
        text = buffer.get_text(buffer.get_start_iter(), buffer.get_end_iter(), True)
        self.assertIn('Offline snapshot', text)
        self.assertNotIn('pair_SYNTHETIC_REPAIR_SECRET', text)
        self.capture('07-repair-refusal')

    def test_repair_ack_failed_status_widgets_offer_readback_only_refresh(self):
        self.repair_preview()
        original = self.backend.run
        fail_status = [True]
        def backend(op, payload):
            if op == 'status' and fail_status[0]:
                self.backend.calls.append((op, copy.deepcopy(payload)))
                raise gui.HostError('Normal status readback failed. No readiness was verified.')
            result = original(op, payload)
            if op == 'repair' and fail_status[0]:
                result['status'] = dict(ok=False, operation='status', output='',
                                        error='Normal status readback failed. No readiness was verified.')
            return result
        with patch.object(self.backend, 'run', side_effect=backend):
            self.respond('Repair this existing host?', Gtk.ResponseType.OK)
            self.click(self.window.repair_button)
            self.assertFalse(self.window.controls.get_visible())
            self.assertFalse(self.window.review.get_visible())
            self.assertFalse(self.window.controller.installed)
            self.assertTrue(self.window.refresh_button.get_sensitive())
            self.assertFalse(self.window.buttons['doctor'].get_sensitive())
            self.assertIn('readback failed', self.window.message_label.get_text())
            self.assertFalse(self.window.endpoint_label.get_visible())
            fail_status[0] = False
            self.backend.output = READY.replace('sha256/EXAMPLE-TEST-PIN', 'sha256/' + 'A' * 43 + '=')
            self.click(self.window.refresh_button)
        self.assertEqual([op for op, _ in self.backend.calls], ['preview', 'repair', 'status'])
        self.assertTrue(self.window.controls.get_visible())
        self.assertIn('Ready', self.window.state_label.get_text())

    def test_first_launch_has_no_calls_and_accessible_focus(self):
        self.assertEqual(self.backend.calls, [])
        self.assertFalse(self.window.review.get_visible())
        self.assertFalse(self.window.controls.get_visible())
        self.assertFalse(self.window.refresh_button.get_sensitive())
        self.assertFalse(self.window.endpoint_label.get_visible())
        self.assertFalse(self.window.pin_label.get_visible())
        self.assertIn('Check host', self.window.check_button.get_accessible().get_name())
        self.assertIs(self.window.get_focus(), self.window.check_button)
        self.capture('01-first-launch')

    def test_device_snapshot_uses_literal_labels_expires_and_never_auto_prompts(self):
        self.current()
        self.assertTrue(self.window.devices_button.get_sensitive())
        self.assertEqual([op for op, _ in self.backend.calls], ['preview'])
        self.click(self.window.devices_button)
        self.assertEqual([op for op, _ in self.backend.calls], ['preview', 'devices'])
        self.assertEqual(len(self.window.devices_store), 2)
        self.assertEqual(self.window.devices_store[0][0], '<b>Tablet & Phone</b>')
        self.assertIn('Recently active', self.window.devices_store[0][3])
        self.assertIn('not proof of offline', self.window.devices_store[1][3])
        self.window.devices_tree.grab_focus()
        self.capture('08-devices-snapshot')
        self.window.controller.devices_received_at -= 31
        self.window.tick_devices()
        self.assertIn('Out of date', self.window.devices_summary.get_text())
        self.assertIn('unknown', self.window.devices_store[0][3])
        self.assertEqual([op for op, _ in self.backend.calls], ['preview', 'devices'])

    def test_devices_cancel_failure_empty_retry_and_repeated_click(self):
        self.current()
        self.backend.gate = threading.Event()
        self.window.devices_button.clicked()
        pump_until(lambda: len(self.backend.calls) == 2)
        self.window.devices_button.clicked()
        self.assertEqual(len(self.backend.calls), 2)
        self.backend.gate.set()
        pump_until(lambda: not self.window.controller.busy)
        self.backend.gate = None
        self.backend.failure = gui.AuthCancelled('cancelled')
        self.click(self.window.devices_button)
        self.assertIn('cancelled', self.window.devices_summary.get_text())
        self.assertEqual(len(self.window.devices_store), 0)
        self.backend.failure = gui.HostError('private backend error')
        self.click(self.window.devices_button)
        self.assertIn('unknown', self.window.devices_summary.get_text())
        self.assertNotIn('private backend error', self.window.devices_summary.get_text())
        self.backend.failure = None
        self.backend.device_rows = []
        self.click(self.window.devices_button)
        self.assertIn('No paired or revoked devices', self.window.devices_summary.get_text())
        self.assertEqual(len(self.window.devices_store), 0)

    def test_review_real_widgets_and_explicit_prerequisite_checkbox(self):
        self.click(self.window.check_button)
        self.assertTrue(self.window.review.get_visible())
        for actual in ('192.168.50.20', '192.168.50.0/24', 'enp3s0', 'https://192.168.50.20:8443'):
            self.assertIn(actual, self.window.review_text.get_text())
        self.assertFalse(self.window.setup_button.get_sensitive())
        self.window.allow_prerequisites.set_active(True)
        self.assertTrue(self.window.setup_button.get_sensitive())
        self.capture('02-reviewed-setup')
        self.click(self.window.setup_button)
        payload = next(data for op, data in self.backend.calls if op == 'setup')
        self.assertEqual(payload, {'expectedPreview': PREVIEW, 'allowPrerequisites': True})
        self.assertTrue(self.window.controls.get_visible())
        self.assertIn('Ready', self.window.state_label.get_text())
        self.assertFalse(self.window.review.get_visible())

    def test_current_controls_start_readback_and_stop_cancel_confirm(self):
        self.current()
        self.assertFalse(self.window.review.get_visible())
        self.capture('03-host-ready')
        self.click(self.window.start_button)
        self.assertEqual(self.backend.calls[-1][0], 'start')
        self.assertNotIn('status', [op for op, _ in self.backend.calls])
        count = len(self.backend.calls)
        self.respond('Stop the host?', Gtk.ResponseType.CANCEL)
        self.click(self.window.stop_button)
        self.assertEqual(len(self.backend.calls), count)
        self.respond('Stop the host?', Gtk.ResponseType.OK)
        self.backend.output = 'Database service: inactive\nApplication service: inactive\nHTTPS readiness: no\n'
        self.click(self.window.stop_button)
        self.assertEqual(self.window.state_label.get_text(), 'Stopped')
        self.assertEqual(self.window.pin_label.get_text(), '')
        self.respond('Restart the host?', Gtk.ResponseType.OK)
        self.backend.output = READY
        self.click(self.window.restart_button)
        self.assertEqual(self.backend.calls[-1][0], 'restart')
        self.assertNotIn('status', [op for op, _ in self.backend.calls])

    def test_thread_busy_responsive_and_close_warning(self):
        self.backend.gate = threading.Event()
        self.window.check_button.clicked()
        pump_until(lambda: bool(self.backend.calls))
        self.assertTrue(self.window.controller.busy)
        self.assertFalse(self.window.check_button.get_sensitive())
        self.assertNotEqual(self.backend.threads[0], threading.get_ident())
        dispatched = []
        GLib.idle_add(lambda: dispatched.append(True) and False)
        pump_until(lambda: bool(dispatched))
        self.respond('Operation in progress', Gtk.ResponseType.OK)
        self.assertTrue(self.window.on_close())
        self.assertEqual(len(self.backend.calls), 1)
        self.backend.gate.set()
        pump_until(lambda: not self.window.controller.busy)
        self.assertTrue(self.window.check_button.get_sensitive())

    def test_cancel_failure_partial_and_retry(self):
        self.current()
        self.backend.failure = gui.AuthCancelled('cancelled')
        self.click(self.window.refresh_button)
        self.assertIn('cancelled', self.window.message_label.get_text())
        self.assertEqual(self.window.endpoint_label.get_text(), '')
        self.assertEqual(self.window.controller.status['state'], 'unknown')
        self.backend.failure = None
        self.backend.output = READY.replace('HTTPS readiness: yes', 'HTTPS readiness: no')
        self.click(self.window.refresh_button)
        self.assertIn('not ready', self.window.state_label.get_text())
        self.backend.output = READY
        self.click(self.window.refresh_button)
        self.assertEqual(self.window.controller.status['state'], 'ready')

    def test_helper_refusal_details_are_visible_and_pairing_codes_are_redacted(self):
        self.current()
        self.backend.failure = gui.HostError('command failed (exit 1)', details='Current physical LAN changed. Restore the recorded address. pair_SYNTHETIC_ERROR_SECRET')
        self.click(self.window.refresh_button)
        buffer = self.window.details.get_buffer()
        text = buffer.get_text(buffer.get_start_iter(), buffer.get_end_iter(), True)
        self.assertIn('Current physical LAN changed', text)
        self.assertIn('Restore the recorded address', text)
        self.assertNotIn('pair_SYNTHETIC_ERROR_SECRET', text)
        self.assertIn('[pairing code removed]', text)
        self.assertEqual(self.window.controller.status['state'], 'unknown')
        self.assertTrue(self.window.details.get_visible())
        self.capture('04-refusal-details')

    def test_empty_preview_failure_has_visible_troubleshooting_fallback(self):
        failure = dict(ok=False, operation='preview', output='', error='deployment preview failed (exit 2)')
        with patch.object(self.backend, 'run', return_value=failure):
            self.click(self.window.check_button)
        buffer = self.window.details.get_buffer()
        text = buffer.get_text(buffer.get_start_iter(), buffer.get_end_iter(), True)
        self.assertIn('deployment preview failed (exit 2)', text)
        self.assertIn('no diagnostic output', text.lower())
        self.assertIn('No successful result was verified', text)
        self.assertEqual(self.window.controller.status['state'], 'unknown')
        self.assertFalse(self.window.review.get_visible())
        self.assertTrue(self.window.details.get_visible())
        self.capture('05-empty-preview-failure')

    def test_diagnostics_are_literal_and_secrets_removed(self):
        self.current()
        self.click(self.window.buttons['doctor'])
        buffer = self.window.details.get_buffer()
        text = buffer.get_text(buffer.get_start_iter(), buffer.get_end_iter(), True)
        self.assertIn('<b>literal diagnostic</b>', text)
        self.assertNotIn('pair_SYNTHETIC_HIDDEN', text)
        self.assertEqual(self.window.controller.status['state'], 'ready')

    def test_pair_modal_is_ephemeral_dismissed_and_expired(self):
        self.current()
        self.respond('Pair a phone', Gtk.ResponseType.OK, 'Smoke phone')
        self.click(self.window.pair_button)
        self.assertIsNotNone(self.window.pair_dialog)
        label = self.window.pair_code_label
        self.assertEqual(label.get_text(), PAIR_CODE)
        self.assertTrue(self.window.pair_qr_matrix)
        self.assertNotIn(PAIR_CODE, self.window.controller.details + self.window.controller.message)
        self.capture('08-synthetic-qr-pairing')
        self.assertNotIn('pair_SYNTHETIC', self.window.controller.details + self.window.controller.message)
        self.window.pair_dialog.response(Gtk.ResponseType.CLOSE)
        self.assertIsNone(self.window.controller.pairing)
        self.assertEqual(label.get_text(), '')
        self.assertIsNone(self.window.pair_dialog)
        self.assertEqual(self.window.pair_qr_matrix, [])
        self.respond('Pair a phone', Gtk.ResponseType.OK, 'Smoke phone')
        self.click(self.window.pair_button)
        self.window.controller.pairing['expires'] = time.time() - 1
        pump_until(lambda: self.window.pair_dialog is None, timeout=3)
        self.assertIsNone(self.window.controller.pairing)
        self.assertIn('expired', self.window.message_label.get_text())

    def test_missing_cairo_bridge_keeps_manual_pairing_usable(self):
        self.current()
        self.respond('Pair a phone', Gtk.ResponseType.OK, 'Smoke phone')
        with patch.object(gi, 'require_foreign', side_effect=ImportError("No module named 'gi._gi_cairo'")):
            self.click(self.window.pair_button)
        self.assertIsNotNone(self.window.pair_dialog)
        self.assertEqual(self.window.pair_qr_matrix, [])
        self.assertEqual(self.window.pair_code_label.get_text(), PAIR_CODE)
        def descendants(widget):
            yield widget
            if isinstance(widget, Gtk.Container):
                for child in widget.get_children():
                    yield from descendants(child)
        widgets = list(descendants(self.window.pair_dialog))
        self.assertFalse(any(isinstance(widget, Gtk.DrawingArea) for widget in widgets))
        self.assertTrue(any(isinstance(widget, Gtk.Expander) and widget.get_expanded() for widget in widgets))
        self.assertTrue(any(isinstance(widget, Gtk.Label) and 'QR scanning is unavailable' in widget.get_text() for widget in widgets))
        self.assertNotIn(PAIR_CODE, self.window.controller.details + self.window.controller.message)
        self.window.pair_dialog.response(Gtk.ResponseType.CLOSE)
        self.assertIsNone(self.window.controller.pairing)
        self.assertIsNone(self.window.pair_dialog)

    def test_legacy_migration_widget_requires_explicit_confirmation(self):
        self.window.destroy()
        self.migration.return_value = 'known'
        self.window = gui.make_window(self.backend)
        self.assertTrue(self.window.migration_button.get_visible())
        self.respond('Replace the old terminal launcher?', Gtk.ResponseType.CANCEL)
        self.window.migration_button.clicked()
        self.assertFalse(any(call.kwargs.get('replace') for call in self.migration.call_args_list))
        self.migration.return_value = 'replaced'
        self.respond('Replace the old terminal launcher?', Gtk.ResponseType.OK)
        self.window.migration_button.clicked()
        self.assertTrue(any(call.kwargs.get('replace') for call in self.migration.call_args_list))
        self.assertIn('graphical launcher', self.window.migration_label.get_text())
        self.assertEqual(self.backend.calls, [])


if __name__ == '__main__':
    unittest.main(verbosity=2)
