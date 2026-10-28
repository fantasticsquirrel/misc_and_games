"""Public print QR and local approval boundaries; synthetic data, no live host."""
import copy
from datetime import datetime, timezone
import importlib.machinery
import importlib.util
import json
from pathlib import Path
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


admin = load('approval_pairing_admin', ROOT / 'desktop/admin')
gui = load('approval_pairing_gui', ROOT / 'desktop/gui.py')
NOW = 1800000000.0
stamp = lambda value: datetime.fromtimestamp(value, timezone.utc).isoformat(timespec='milliseconds').replace('+00:00', 'Z')
PIN = 'sha256/' + 'A' * 43 + '='
READY = ('Database service: active\nApplication service: active\nHTTPS readiness: yes\n'
         'Address: 192.168.50.10\nPort: 8443\nCertificate PIN: ' + PIN + '\n')
ROW = dict(requestId='11111111-1111-4111-8111-111111111111', displayName='Alex', deviceLabel='Phone <b>&',
           comparisonCode='004210', expiresAt=stamp(NOW + 300))
SNAPSHOT = dict(schemaVersion=1, observedAt=stamp(NOW), requests=[ROW])


class PublicQrTests(unittest.TestCase):
    def test_print_payload_has_only_exact_public_identity_and_no_expiry(self):
        metadata = gui.public_server_metadata(gui.parse_status(READY))
        raw = gui.server_qr_payload(metadata)
        self.assertEqual(raw, 'LGHSERVER1:' + json.dumps(dict(host='192.168.50.10', port=8443,
            certificatePin=PIN, serverId='lgh_' + 'A' * 43), separators=(',', ':')))
        self.assertEqual(set(metadata), {'host', 'port', 'certificatePin', 'serverId'})
        for bad in (dict(metadata, pairingCode='pair_'+'A'*43), dict(metadata, expiresAt=stamp(NOW)),
                    dict(metadata, serverId='lgh_'+'B'*43), dict(metadata, port=True)):
            with self.assertRaises(gui.HostError):
                gui.server_qr_payload(bad)

    def test_print_refuses_stale_unready_or_invalid_public_status(self):
        base = gui.parse_status(READY)
        for change in ({'state': 'stopped'}, {'address': '127.0.0.1'}, {'address': '8.8.8.8'},
                       {'address': 'server.local'}, {'address': '192.168.050.10'}, {'port': '08443'},
                       {'port': '443'}, {'pin': PIN[:-2]+'B='}, {'pin': 'pair_secret'}):
            with self.subTest(change=change), self.assertRaises(gui.HostError):
                gui.public_server_metadata(dict(base, **change))

    def test_svg_is_static_public_data_and_has_quiet_zone(self):
        try:
            import qrcode
        except ImportError:
            self.skipTest('python3-qrcode is required for local matrix test')
        metadata = gui.public_server_metadata(gui.parse_status(READY))
        raw = gui.printable_server_svg(metadata)
        parsed = ET.fromstring(raw)
        self.assertEqual(parsed.tag, '{http://www.w3.org/2000/svg}svg')
        self.assertNotIn('<script', raw)
        self.assertNotIn('href=', raw)
        for secret in ('pair_', 'req_', 'dev_', 'sess_'):
            self.assertNotIn(secret, raw)
        matrix = gui.qr_matrix(gui.server_qr_payload(metadata))
        self.assertTrue(all(not item for row in matrix[:4] + matrix[-4:] for item in row))
        self.assertTrue(all(not item for row in matrix for item in row[:4] + row[-4:]))
        try:
            import numpy as np
            import zxingcpp
        except ImportError:
            return
        raster = np.repeat(np.repeat(np.array(matrix, dtype=np.uint8), 5, axis=0), 5, axis=1)
        decoded = zxingcpp.read_barcode(255 - raster * 255)
        self.assertIsNotNone(decoded)
        self.assertEqual(decoded.text, gui.server_qr_payload(metadata))

    def test_svg_structure_is_public_only_without_installed_encoder(self):
        metadata = gui.public_server_metadata(gui.parse_status(READY))
        with patch.object(gui, 'qr_matrix', return_value=[[False]*9 for _ in range(9)]) as matrix:
            raw = gui.printable_server_svg(metadata)
        matrix.assert_called_once_with(gui.server_qr_payload(metadata))
        self.assertEqual(ET.fromstring(raw).tag, '{http://www.w3.org/2000/svg}svg')
        for unsafe in ('<script', 'href=', 'pair_', 'req_', 'dev_', 'sess_'):
            self.assertNotIn(unsafe, raw)
        self.assertIn('192.168.50.10:8443', raw)
        self.assertIn('no password', raw)
        svg = ET.fromstring(raw)
        labels = svg.findall('.//{http://www.w3.org/2000/svg}text')
        self.assertTrue(all(len(label.text or '') <= 72 for label in labels))
        self.assertTrue(all(float(label.attrib['y']) + float(label.attrib['font-size']) < float(svg.attrib['height']) for label in labels))

    def test_print_action_freshly_reads_public_status_without_pairing_action(self):
        calls = []
        class Backend:
            def run(self, operation, payload):
                calls.append((operation, payload))
                return dict(ok=True, operation=operation, output=READY)
        c = gui.Controller(Backend(), lambda fn: fn(), lambda: None, launch=lambda fn: fn())
        c.installed = True
        self.assertTrue(c.request_public_qr())
        self.assertEqual(calls, [('status', {})])
        self.assertEqual(c.public_qr['certificatePin'], PIN)
        self.assertIsNone(c.pairing)
        self.assertEqual(gui.admin_argv('status'), ['/usr/bin/pkexec', '/usr/lib/little-game-hub-host/public-status'])


class PendingRequestTests(unittest.TestCase):
    def setUp(self):
        self.clock = patch.object(gui.time, 'time', return_value=NOW)
        self.clock.start()
        self.addCleanup(self.clock.stop)

    def test_exact_snapshot_and_payload_no_guest_proof_allowed(self):
        for parser in (gui.parse_pairing_requests, admin.parse_pairing_requests):
            self.assertEqual(parser(copy.deepcopy(SNAPSHOT)), SNAPSHOT)
            for field in ('requestProof', 'deviceCredential', 'sessionToken', 'source', 'pairingCode'):
                bad = copy.deepcopy(SNAPSHOT)
                bad['requests'][0][field] = 'SECRET'
                with self.subTest(field=field), self.assertRaises(Exception):
                    parser(bad)
            for change in ({'requests': [ROW]*65}, {'requests': [ROW, ROW]}, {'schemaVersion': True},
                           {'observedAt': stamp(NOW+6)}, {'extra': 'SECRET'}):
                with self.subTest(change=change), self.assertRaises(Exception):
                    parser(dict(SNAPSHOT, **change))

    def test_immutable_names_and_code_expiry_are_strict(self):
        for change in ({'comparisonCode': '4210'}, {'comparisonCode': 4210}, {'requestId': 'other'},
                       {'displayName': 'Alex\u202e'}, {'deviceLabel': ' phone'}, {'displayName': 'Ａlex'},
                       {'expiresAt': '2026-02-30T00:00:00.000Z'}, {'expiresAt': stamp(NOW+306)},
                       {'expiresAt': stamp(NOW)}):
            value = copy.deepcopy(SNAPSHOT)
            value['requests'][0].update(change)
            for parser in (gui.parse_pairing_requests, admin.parse_pairing_requests):
                with self.subTest(parser=parser.__name__, change=change), self.assertRaises(Exception):
                    parser(value)

    def test_listing_is_local_read_only_but_decisions_retain_full_admin(self):
        self.assertEqual(gui.admin_argv('pairing-requests'), ['/usr/bin/pkexec', '/usr/lib/little-game-hub-host/local-view', 'pairing-requests'])
        for action in ('pairing-approve', 'pairing-deny'):
            self.assertEqual(gui.admin_argv(action), ['/usr/bin/pkexec', '/usr/lib/little-game-hub-host/admin', action])
        public_source = (ROOT / 'desktop/public-status').read_text()
        self.assertNotIn('pairing-approve', public_source)
        self.assertNotIn('pairing-requests', public_source)

    def test_controller_requires_review_confirmation_and_current_exact_row(self):
        calls=[]
        class Backend:
            def run(self, operation, payload):
                calls.append((operation, copy.deepcopy(payload)))
                extra = dict(pairingRequests=copy.deepcopy(SNAPSHOT)) if operation == 'pairing-requests' else dict(pairingDecision=dict(requestId=ROW['requestId'], status='approved'))
                return dict(ok=True, operation=operation, output='', **extra)
        c = gui.Controller(Backend(), lambda fn: fn(), lambda: None, launch=lambda fn: fn())
        c.installed = True
        self.assertFalse(c.request('pairing-approve', {'request': ROW}, confirmed=True))
        c.request('pairing-requests')
        self.assertFalse(c.request('pairing-approve', {'request': ROW}))
        self.assertFalse(c.request('pairing-approve', {'request': ROW}, confirmed=1))
        self.assertFalse(c.request('pairing-approve', {'request': dict(ROW, displayName='Wrong')}, confirmed=True))
        with patch.object(gui.time, 'time', return_value=NOW+300):
            self.assertFalse(c.request('pairing-approve', {'request': ROW}, confirmed=True))
        self.assertTrue(c.request('pairing-approve', {'request': ROW}, confirmed=True))
        self.assertIsNone(c.pairing_requests)
        self.assertEqual([entry[0] for entry in calls], ['pairing-requests', 'pairing-approve'])
        self.assertFalse(c.request('pairing-approve', {'request': ROW}, confirmed=True))

    def test_helper_passes_expected_row_only_in_bounded_stdin_and_checks_receipt(self):
        calls=[]
        def runner(argv, **kwargs):
            calls.append((argv, kwargs))
            return subprocess.CompletedProcess(argv, 0, json.dumps(dict(requestId=ROW['requestId'], status='approved')), '')
        with patch.object(admin.os, 'geteuid', return_value=0), patch.object(admin, 'validate_paths'):
            reply = admin.handle('pairing-approve', {'request': ROW}, runner=runner)
        self.assertTrue(reply['ok'])
        self.assertEqual(calls[0][0], [str(admin.MANAGER), 'pairing-approve'])
        self.assertEqual(json.loads(calls[0][1]['input_text']), ROW)
        self.assertIsNone(calls[0][1]['timeout'])
        self.assertEqual(reply['output'], '')
        def wrong(argv, **kwargs):
            return subprocess.CompletedProcess(argv, 0, json.dumps(dict(requestId='22222222-2222-4222-8222-222222222222', status='approved')), '')
        with patch.object(admin.os, 'geteuid', return_value=0), patch.object(admin, 'validate_paths'):
            reply = admin.handle('pairing-approve', {'request': ROW}, runner=wrong)
        self.assertFalse(reply['ok'])
        self.assertEqual(reply['output'], '')

    def test_real_child_pipe_carries_only_bounded_json_stdin(self):
        original = subprocess.Popen
        def boundary(argv, **kwargs):
            self.assertEqual(argv, [str(admin.MANAGER), 'pairing-approve'])
            self.assertEqual(kwargs['env'], admin.clean_environment())
            self.assertEqual(kwargs['stdin'], subprocess.PIPE)
            script = 'import json,sys; value=json.load(sys.stdin); assert value==' + repr(ROW) + '; print("accepted")'
            return original([sys.executable, '-I', '-c', script], **kwargs)
        with patch.object(admin.subprocess, 'Popen', side_effect=boundary):
            result = admin.run_process([str(admin.MANAGER), 'pairing-approve'], env=admin.clean_environment(),
                                       timeout=None, input_text=json.dumps(ROW))
        self.assertEqual((result.returncode, result.stdout, result.stderr), (0, 'accepted\n', ''))
        with patch.object(admin.subprocess, 'Popen') as child, self.assertRaises(admin.Refusal):
            admin.run_process([str(admin.MANAGER), 'pairing-approve'], env=admin.clean_environment(),
                              timeout=None, input_text='x'*4097)
        child.assert_not_called()

    def test_helper_errors_never_echo_child_credentials_or_roster(self):
        def runner(argv, **kwargs):
            return subprocess.CompletedProcess(argv, 1, 'req_SECRET dev_SECRET Alex', 'pair_SECRET')
        with patch.object(admin.os, 'geteuid', return_value=0), patch.object(admin, 'validate_paths'):
            reply = admin.handle('pairing-requests', {}, runner=runner)
        self.assertFalse(reply['ok'])
        self.assertNotIn('SECRET', json.dumps(reply))
        self.assertNotIn('Alex', json.dumps(reply))

    def test_legacy_repair_still_refuses_new_migration_before_mutation(self):
        source = (ROOT / 'Install').read_text()
        self.assertIn('"006_viewer_membership.sql","007_pairing_requests.sql"', source)
        self.assertIn('cmp -s "$release/schema-migrations.json" "$PAYLOAD_DIR/runtime/schema-migrations.json"', source)
        self.assertIn('use the reviewed six-migration repair release first, then perform a normal update', source)
        self.assertIn('pairing_requests_command "$COMMAND" "$@"', source)


if __name__ == '__main__':
    unittest.main()
