"""Ephemeral local QR bootstrap tests. Only synthetic credentials; no host access."""
import importlib.util
import json
from pathlib import Path
import time
import types
import unittest
from unittest.mock import Mock, patch

PATH = Path(__file__).resolve().parents[1] / 'desktop' / 'gui.py'
spec = importlib.util.spec_from_file_location('lgh_qr_gui', PATH)
gui = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gui)

CODE = 'pair_' + 'A' * 43
PIN = 'sha256/' + 'A' * 43 + '='
NOW = 1800000000
EXPIRY = '2027-01-15T08:05:00.000Z'


def response(host='192.168.50.20', port='8443', pin=PIN, code=CODE, expiry=EXPIRY):
    return (f'  Server address: {host}\n  Port: {port}\n  Certificate PIN: {pin}\n'
            f'  One-time pairing code: {code}\nThe code expires at {expiry} and is redeemed over pinned HTTPS.')


class PairingQrTests(unittest.TestCase):
    def setUp(self):
        self.clock = patch.object(gui.time, 'time', return_value=NOW)
        self.clock.start()
        self.addCleanup(self.clock.stop)

    def test_payload_uses_same_authorized_response_and_unchanged_credential(self):
        pairing = gui.parse_pairing(response())
        raw = gui.pairing_payload(pairing)
        self.assertTrue(raw.startswith('LGHPAIR1:'))
        self.assertNotIn('https:', raw)
        self.assertEqual(json.loads(raw[9:]), dict(host='192.168.50.20', port=8443,
                         certificatePin=PIN, pairingCode=CODE, expiresAt=EXPIRY))
        self.assertEqual(pairing['expires'], NOW + 300)
        self.assertLess(len(raw), 512)

    def test_missing_legacy_connection_metadata_retains_manual_fallback_only(self):
        old = f'One-time pairing code: {CODE}\nThe code expires at {EXPIRY}'
        pairing = gui.parse_pairing(old)
        self.assertEqual(pairing['code'], CODE)
        with self.assertRaises(gui.HostError):
            gui.pairing_payload(pairing)

    def test_invalid_ambiguous_or_incomplete_metadata_cannot_generate_qr(self):
        bad = [response(host=value) for value in ('127.0.0.1', '8.8.8.8', '192.168.01.1', 'example.com', '10.0.0.1/path')]
        bad += [response(port=value) for value in ('443', '65536', '08443', '8443?code=foo')]
        bad += [response(pin=value) for value in ('sha256/not-a-pin', PIN[:-2] + 'B=', 'https://example.com')]
        bad += [response(code='pair_SHORT'), response(expiry='2027-01-15T09:00:00Z'),
                response() + '\nServer address: 192.168.50.21', response().replace('  Port: 8443\n', ''),
                response() + '\nOne-time pairing code: ' + CODE]
        for value in bad:
            with self.subTest(value=value), self.assertRaises(gui.HostError) as caught:
                gui.parse_pairing(value)
            self.assertNotIn(CODE, str(caught.exception))

    def test_expiry_is_checked_before_rendering_and_secrets_redacted(self):
        pairing = gui.parse_pairing(response())
        with patch.object(gui.time, 'time', return_value=NOW + 301), self.assertRaises(gui.HostError):
            gui.pairing_payload(pairing)
        self.assertNotIn(CODE, gui.redact(gui.pairing_payload(pairing)))

    def test_local_matrix_quiet_zone_and_decodable_round_trip(self):
        try:
            import qrcode
        except ImportError:
            self.skipTest('Install python3-qrcode (the host package dependency) to exercise the real encoder')
        pairing = gui.parse_pairing(response())
        matrix = gui.pairing_matrix(pairing)
        size = len(matrix)
        self.assertGreater(size, 21)
        self.assertTrue(all(len(row) == size for row in matrix))
        self.assertTrue(all(not cell for row in matrix[:4] + matrix[-4:] for cell in row))
        self.assertTrue(all(not cell for row in matrix for cell in row[:4] + row[-4:]))
        # Decoder is a development-only independent check, not a host dependency.
        try:
            import numpy as np
            import zxingcpp
        except ImportError:
            return
        image = np.repeat(np.repeat(np.array(matrix, dtype=np.uint8), 5, axis=0), 5, axis=1)
        decoded = zxingcpp.read_barcode(255 - image * 255)
        self.assertIsNotNone(decoded)
        self.assertEqual(decoded.text, gui.pairing_payload(pairing))

    def test_display_checks_cairo_bridge_before_encoding(self):
        calls = []
        bridge = types.SimpleNamespace(require_foreign=lambda name: calls.append(('bridge', name)))
        matrix = [[False, True], [True, False]]
        def encode(pairing):
            calls.append(('encode', pairing))
            return matrix
        pairing = gui.parse_pairing(response())
        with patch.dict('sys.modules', {'gi': bridge}), patch.object(gui, 'pairing_matrix', side_effect=encode):
            self.assertIs(gui.pairing_display_matrix(pairing), matrix)
        self.assertEqual(calls, [('bridge', 'cairo'), ('encode', pairing)])

    def test_missing_cairo_bridge_raises_before_building_secret_matrix(self):
        bridge = types.SimpleNamespace(require_foreign=Mock(side_effect=ImportError("No module named 'gi._gi_cairo'")))
        pairing = gui.parse_pairing(response())
        with patch.dict('sys.modules', {'gi': bridge}), patch.object(gui, 'pairing_matrix') as encoder:
            with self.assertRaises(ImportError):
                gui.pairing_display_matrix(pairing)
        bridge.require_foreign.assert_called_once_with('cairo')
        encoder.assert_not_called()

    def test_missing_gi_retains_the_same_manual_fallback_error(self):
        with patch.dict('sys.modules', {'gi': None}), patch.object(gui, 'pairing_matrix') as encoder:
            with self.assertRaises(ImportError):
                gui.pairing_display_matrix(gui.parse_pairing(response()))
        encoder.assert_not_called()


if __name__ == '__main__':
    unittest.main()
