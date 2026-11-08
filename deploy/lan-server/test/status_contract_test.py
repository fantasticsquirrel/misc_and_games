"""Real curl -> installer status -> admin -> GUI contracts at isolated seams.

No real host service, identity or database is accessed. Only closed loopback
connections are exercised; context/service lookup and the trusted runner are seams.
"""
import importlib.machinery
import importlib.util
import json
import os
from pathlib import Path
import socket
import subprocess
import tempfile
import unittest
from unittest import mock

ROOT = Path(__file__).resolve().parents[3]


def load(name, path):
    loader = importlib.machinery.SourceFileLoader(name, str(path))
    spec = importlib.util.spec_from_loader(name, loader)
    module = importlib.util.module_from_spec(spec)
    loader.exec_module(module)
    return module


class StatusContractTests(unittest.TestCase):
    def setUp(self):
        self.admin = load('lgh_contract_admin', ROOT / 'deploy/lan-server/desktop/admin')
        self.gui = load('lgh_contract_gui', ROOT / 'deploy/lan-server/desktop/gui.py')
        self.temp = tempfile.TemporaryDirectory(prefix='lgh-status-contract-')
        self.addCleanup(self.temp.cleanup)
        self.directory = Path(self.temp.name)
        (self.directory / 'runtime-protocol.json').write_text('{"protocolVersion":3}')
        (self.directory / 'runtime-games.json').write_text(json.dumps(['battleship.naval.v1', 'capture-globe.conquest.v1', 'checkers.american.v1', 'chess.casual.v1']))
        self.port = socket.socket()
        self.port.bind(('127.0.0.1', 0))  # Bound but not listening: reserve a refused local endpoint.
        self.addCleanup(self.port.close)
        source = (ROOT / 'deploy/lan-server/Install').read_text()
        self.functions = '\n'.join(name + '() {' + source.split(name + '() {', 1)[1].split('\n}\n', 1)[0] + '\n}\n' for name in ('readiness_check_once', 'readiness_check', 'status_command'))

    def real_status(self, active):
        # Use a real certificate so curl reaches the closed endpoint rather than
        # failing on a deliberately malformed CA. The private key is fixture-only.
        cert, key = self.directory / 'certificate.pem', self.directory / 'key.pem'
        subprocess.run(['/usr/bin/openssl', 'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-days', '1', '-subj', '/CN=Local fixture', '-keyout', str(key), '-out', str(cert)], check=True, capture_output=True)
        script = self.functions + '''
load_installed_context() { :; }
state_value() { case "$1" in installed) echo true;; releaseId) echo 0.1.14-1111111111111111;; esac; }
note() { printf '%s\n' "$*"; }
service_command() { [[ $ACTIVE == 1 ]]; }
certificate_pin() { printf 'sha256/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=\n'; }
sleep() { :; }  # Only remove retry delay; do not substitute curl/HTTPS behavior.
curl() { printf 'attempt\n' >>"$COUNT"; /usr/bin/curl "$@"; }
status_command
'''
        env = dict(os.environ, TEST_MODE='0', ACTIVE='1' if active else '0', CURRENT_LINK=str(self.directory), TLS_CERT=str(cert), BIND_ADDRESS='127.0.0.1', LAN_PORT=str(self.port.getsockname()[1]), COUNT=str(self.directory / 'curl-count'))
        return subprocess.run(['/bin/bash', '-c', 'set -o pipefail\n' + script], env=env, capture_output=True, text=True, timeout=15)

    def helper(self, operation, result):
        with mock.patch.object(self.admin, 'validate_paths'), mock.patch.object(self.admin.os, 'geteuid', return_value=0):
            return self.admin.handle(operation, {}, runner=lambda *args, **kwargs: result)

    def controller(self, response):
        class Backend:
            def run(_, operation, payload):
                return response
        return self.gui.Controller(Backend(), lambda f: f(), lambda: None, launch=lambda f: f())

    def test_stopped_production_status_is_clean_and_reaches_gui_as_stopped(self):
        result = self.real_status(False)
        self.assertEqual(result.returncode, 1)
        self.assertEqual(result.stderr, '', 'expected stopped status must not leak 40 failed curl probes')
        self.assertFalse((self.directory / 'curl-count').exists(), 'do not probe HTTPS when services are stopped')
        reply = self.helper('status', result)
        self.assertTrue(reply['ok'], reply)
        controller = self.controller(reply)
        controller.request('status')
        self.assertEqual(controller.status['state'], 'stopped')

    def test_active_but_unreachable_https_is_partial_not_an_invalid_status_response(self):
        result = self.real_status(True)
        self.assertEqual(result.returncode, 1)
        self.assertEqual(result.stderr, '')
        self.assertEqual((self.directory / 'curl-count').read_text().splitlines(), ['attempt'] * 40, 'retain the existing bounded active-service readiness retry contract')
        reply = self.helper('status', result)
        self.assertTrue(reply['ok'], reply)
        controller = self.controller(reply)
        controller.request('status')
        self.assertEqual(controller.status['state'], 'partial')
        self.assertNotEqual(controller.status['state'], 'ready')

    def test_actual_helper_refusal_survives_controller_with_secret_redaction(self):
        output = 'Little Game Hub installer refused: current physical LAN identity differs from installed state\npair_SYNTHETIC_SECRET_ONLY\n'
        result = subprocess.CompletedProcess([], 1, '', output)
        reply = self.helper('doctor', result)
        self.assertFalse(reply['ok'])
        controller = self.controller(reply)
        controller.request('doctor')
        self.assertIn('current physical LAN identity differs', controller.message + controller.details)
        self.assertNotIn('pair_SYNTHETIC_SECRET_ONLY', controller.message + controller.details)
        self.assertIn('[pairing code removed]', controller.details)
        self.assertEqual(controller.status['state'], 'unknown')


if __name__ == '__main__':
    unittest.main()
