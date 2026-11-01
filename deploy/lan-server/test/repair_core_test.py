"""Unprivileged extracted-production repair guards; no services/accounts touched.
Run with TMPDIR set to a safely owned /opt scratch directory, as a nonroot user.
"""
import hashlib
import os
from pathlib import Path
import shlex
import subprocess
import tempfile
import unittest

SOURCE = Path(__file__).resolve().parents[1] / 'Install'


def function(name):
    text = SOURCE.read_text()
    marker = name + '() {'
    if marker not in text:
        return name + '() { printf "missing production repair function: ' + name + '\\n" >&2; return 97; }\n'
    start = text.index(marker)
    return text[start:text.index('\n}\n', start) + 3]


class RepairCoreGuards(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='lgh-repair-core-')
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)

    def shell(self, names, script, values=None):
        prefix = 'set -Eeuo pipefail\nIFS=$\'\\n\\t\'\nTEST_MODE=0\n'
        prefix += 'die() { printf "%s\\n" "$*" >&2; exit 1; }\n'
        prefix += 'warn() { printf "%s\\n" "$*" >&2; }\n'
        for key, value in (values or {}).items():
            prefix += key + '=' + shlex.quote(str(value)) + '\n'
        prefix += '\n'.join(function(name) for name in names)
        return subprocess.run(['/bin/bash', '-c', prefix + '\n' + script], capture_output=True, text=True, timeout=20)

    def test_partial_repair_preview_creates_or_acquires_no_lock(self):
        app = self.root/'application'
        app.mkdir()
        state = self.root/'state.json'
        values = dict(COMMAND='preview', APP_ROOT=app, STATE_FILE=state)
        result = self.shell(['acquire_command_lock'], 'acquire_installer_lock() { printf "LOCK_ACQUIRED\\n"; }; acquire_command_lock', values)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout, '')
        for command in ['repair', 'install', 'update']:
            values['COMMAND'] = command
            result = self.shell(['acquire_command_lock'], 'acquire_installer_lock() { printf "LOCK_ACQUIRED\\n"; }; acquire_command_lock', values)
            self.assertEqual(result.stdout, 'LOCK_ACQUIRED\n')
        values['COMMAND'] = 'preview'
        state.write_text('existing normal state')
        result = self.shell(['acquire_command_lock'], 'acquire_installer_lock() { printf "LOCK_ACQUIRED\\n"; }; acquire_command_lock', values)
        self.assertEqual(result.stdout, 'LOCK_ACQUIRED\n')

    def test_service_observation_preserves_actual_states(self):
        for state in ['inactive', 'active', 'activating', 'deactivating', 'failed', 'reloading']:
            result = self.shell(['repair_service_state'], 'service_command() { printf "%s\\n" ' + state + '; }; repair_service_state test.service')
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(result.stdout.strip(), state)

    def test_unknown_or_failed_service_query_is_not_stopped(self):
        for body in ['printf "unknown\\n"', 'printf "inactive\\n"; return 1', 'printf "inactive\\nactive\\n"', 'true']:
            result = self.shell(['repair_service_state'], 'service_command() { ' + body + '; }; repair_service_state test.service')
            self.assertNotEqual(result.returncode, 0)
            self.assertIn('service state', result.stderr)

    def test_pg_guard_accepts_only_local_plain_pg16_layout(self):
        pg = self.pg_fixture()
        result = self.pg_check(pg)
        self.assertEqual(result.returncode, 0, result.stderr)

    def pg_fixture(self):
        pg = self.root / 'postgresql'
        pg.mkdir(mode=0o700)
        for name, content in {
            'PG_VERSION': '16\n',
            'postgresql.conf': "# initdb\nmax_connections = 100\nshared_buffers = 128MB\ndynamic_shared_memory_type = posix\nmax_wal_size = 1GB\nmin_wal_size = 80MB\nlog_timezone = 'Etc/UTC'\ndatestyle = 'iso, mdy'\ntimezone = 'Etc/UTC'\nlc_messages = 'C'\nlc_monetary = 'C'\nlc_numeric = 'C'\nlc_time = 'C'\ndefault_text_search_config = 'pg_catalog.english'\n",
            'postgresql.auto.conf': '# no ALTER SYSTEM\n',
            'pg_ident.conf': '# no mappings\n',
            'pg_hba.conf': 'local little_game_hub little-game-hub peer\nlocal all little-game-hub-db peer\nlocal all all reject\nhost all all 0.0.0.0/0 reject\nhost all all ::0/0 reject\n',
        }.items():
            p = pg / name
            p.write_text(content)
            p.chmod(0o600)
        (pg / 'pg_tblspc').mkdir(mode=0o700)
        return pg

    def pg_check(self, pg):
        return self.shell(['repair_validate_pgdata'], 'repair_validate_pgdata', {
            'PGDATA': pg, 'DB_UID': os.getuid(), 'APP_GID': os.getgid(),
            'DB_NAME': 'little_game_hub', 'APP_USER': 'little-game-hub', 'DB_USER': 'little-game-hub-db'})

    def test_pg_escapes_preload_auto_configuration_and_permissions_refused(self):
        pg = self.pg_fixture()
        cases = [('postgresql.conf', "include = '/etc/other.conf'\n"),
                 ('postgresql.conf', "shared_preload_libraries = 'evil'\n"),
                 ('postgresql.conf', "data_directory = '/outside'\n"),
                 ('postgresql.auto.conf', 'port = 5432\n'),
                 ('pg_ident.conf', 'map app root\n'), ('PG_VERSION', '17\n'),
                 ('pg_hba.conf', 'local all all trust\n')]
        for name, bad in cases:
            with self.subTest(name=name, bad=bad):
                p = pg / name
                old = p.read_bytes()
                p.write_text(bad)
                result = self.pg_check(pg)
                p.write_bytes(old)
                self.assertNotEqual(result.returncode, 0, result.stdout)
        p = pg / 'postgresql.conf'
        p.chmod(0o666)
        self.assertNotEqual(self.pg_check(pg).returncode, 0)

    def test_pg_recovery_and_backup_startup_controls_refused(self):
        pg = self.pg_fixture()
        for name in ['standby.signal', 'recovery.signal', 'recovery.conf', 'backup_label', 'backup_label.old', 'backup_manifest']:
            with self.subTest(name=name):
                marker = pg/name
                marker.write_text('')
                marker.chmod(0o600)
                self.assertNotEqual(self.pg_check(pg).returncode, 0, name+' can alter startup/recovery posture')
                marker.unlink()

    def test_pg_links_and_hardlinks_refused(self):
        pg = self.pg_fixture()
        outside = self.root / 'outside'
        outside.write_text('unsafe')
        for name in ['pg_tblspc/12345', 'pg_wal']:
            p = pg / name
            p.symlink_to(outside)
            self.assertNotEqual(self.pg_check(pg).returncode, 0)
            p.unlink()
        os.link(pg / 'PG_VERSION', pg / 'duplicate')
        self.assertNotEqual(self.pg_check(pg).returncode, 0)

    def test_repair_https_probe_pins_the_preserved_public_key(self):
        result = self.shell(['readiness_check_once'], 'curl() { printf "%s\\n" "$@" >"$ARGUMENTS"; printf \'{"status":"ready"}\'; }; readiness_check_once', {
            'TRANSACTION_KIND': 'repair', 'REPAIR_PIN': 'sha256/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
            'TLS_CERT': self.root/'server.crt', 'BIND_ADDRESS': '192.168.1.10', 'LAN_PORT': '9443', 'ARGUMENTS': self.root/'arguments'})
        self.assertEqual(result.returncode, 0, result.stderr)
        arguments = (self.root/'arguments').read_text().splitlines()
        self.assertIn('--pinnedpubkey', arguments)
        self.assertIn('sha256//AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=', arguments)
        self.assertIn('--cacert', arguments)

    def test_real_https_readiness_accepts_preserved_pin_and_refuses_wrong_pin(self):
        import base64
        import http.server
        import ssl
        import threading
        cert, key = self.root/'server.crt', self.root/'server.key'
        subprocess.run(['openssl', 'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-sha256', '-nodes', '-days', '1', '-subj', '/CN=Repair test', '-addext', 'subjectAltName=IP:127.0.0.1', '-keyout', str(key), '-out', str(cert)], capture_output=True, check=True)
        public = subprocess.check_output(['openssl', 'x509', '-in', str(cert), '-pubkey', '-noout'])
        der = subprocess.check_output(['openssl', 'pkey', '-pubin', '-outform', 'DER'], input=public)
        pin = 'sha256/'+base64.b64encode(hashlib.sha256(der).digest()).decode()
        class Handler(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                body = b'{"status":"ready"}'
                self.send_response(200)
                self.send_header('Content-Type', 'application/json')
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                self.wfile.write(body)
            def log_message(self, format, *args):
                pass
        server = http.server.HTTPServer(('127.0.0.1', 0), Handler)
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.load_cert_chain(cert, key)
        server.socket = context.wrap_socket(server.socket, server_side=True)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            values = dict(TRANSACTION_KIND='repair', REPAIR_PIN=pin, TLS_CERT=cert, BIND_ADDRESS='127.0.0.1', LAN_PORT=server.server_port)
            result = self.shell(['readiness_check_once'], 'readiness_check_once', values)
            self.assertEqual(result.returncode, 0, result.stderr)
            values['REPAIR_PIN'] = 'sha256/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA='
            self.assertNotEqual(self.shell(['readiness_check_once'], 'readiness_check_once', values).returncode, 0)
        finally:
            server.shutdown()
            server.server_close()
            thread.join(timeout=3)

    def test_reviewed_context_drift_is_equality_not_input_override(self):
        result = self.shell(['check_reviewed_context'], 'check_reviewed_context \'{"operation":"repair","repair":{"hostFingerprint":"changed"}}\'',
                            {'REVIEWED_CONTEXT': '{"operation":"repair","repair":{"hostFingerprint":"old"}}'})
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('changed', result.stderr)

    def test_acknowledgement_required_before_discovery_or_writes(self):
        result = self.shell(['repair_command'], 'preview_command() { printf "SHOULD_NOT_RUN"; }; repair_command --yes --reviewed-context "{}"', {
            'REPAIR_ACK': 'I_ACKNOWLEDGE_REPAIR_ON_ORIGINAL_HOST_PRESERVING_EXISTING_DATA_AND_IDENTITIES'})
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('acknowledgement', result.stderr)
        self.assertNotIn('SHOULD_NOT_RUN', result.stdout)

    def test_offline_proof_requires_pg_ctl_and_clean_control_state(self):
        pg = self.pg_fixture()
        tools = self.root/'bin'
        tools.mkdir()
        ctl = tools/'pg_ctl'
        control = tools/'pg_controldata'
        ctl.write_text('#!/bin/sh\nexit 3\n')
        control.write_text('#!/bin/sh\nprintf "Database cluster state:               shut down\\n"\n')
        ctl.chmod(0o755)
        control.chmod(0o755)
        # Execute the extracted production script against controlled process evidence,
        # not unrelated (and sometimes unreadable) GitHub runner processes.
        proc_root = self.root/'proc'
        proc_root.mkdir()
        wrapper = self.root/'process_fixture.py'
        wrapper.write_text("""import os, sys
from pathlib import Path
from unittest.mock import patch
root = Path(sys.argv[1])
sys.argv = sys.argv[2:]
source = sys.stdin.read()
real_iterdir, real_readlink = Path.iterdir, os.readlink
def iterdir(path):
    return real_iterdir(root if path == Path('/proc') else path)
def readlink(path, *args, **kwargs):
    if Path(path).parent.joinpath('deny-readlink').exists():
        raise PermissionError('fixture process executable is unreadable')
    return real_readlink(path, *args, **kwargs)
with patch.object(Path, 'iterdir', iterdir), patch.object(os, 'readlink', readlink):
    exec(compile(source, '<production offline proof>', 'exec'))
""")
        values = {'PGDATA': pg, 'PG_BIN': tools, 'DB_UID': os.getuid()}
        script = ('python3() { command python3 '+shlex.quote(str(wrapper))+' '+shlex.quote(str(proc_root))+' "$@"; }; '
                  'run_as_db() { "$@"; }; repair_prove_offline')
        result = self.shell(['repair_prove_offline'], script, values)
        self.assertEqual(result.returncode, 0, result.stderr)
        for status in [0, 1, 4, 124]:
            ctl.write_text('#!/bin/sh\nexit '+str(status)+'\n')
            self.assertNotEqual(self.shell(['repair_prove_offline'], script, values).returncode, 0)
        ctl.write_text('#!/bin/sh\nexit 3\n')
        control.write_text('#!/bin/sh\nprintf "Database cluster state:               in production\\n"\n')
        self.assertNotEqual(self.shell(['repair_prove_offline'], script, values).returncode, 0)

        control.write_text('#!/bin/sh\nprintf "Database cluster state:               shut down\\n"\n')
        process = proc_root/'123'
        process.mkdir()
        executable = process/'exe'
        executable.symlink_to('/usr/bin/sleep')
        result = self.shell(['repair_prove_offline'], script, values)
        self.assertEqual(result.returncode, 0, result.stderr)
        for name in ['postgres', 'postmaster']:
            executable.unlink()
            executable.symlink_to('/usr/bin/'+name)
            result = self.shell(['repair_prove_offline'], script, values)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn('postmaster process remains', result.stderr)
        (process/'deny-readlink').touch()
        result = self.shell(['repair_prove_offline'], script, values)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('cannot inspect dedicated DB account process', result.stderr)
        (process/'deny-readlink').unlink()
        executable.unlink()  # A process/executable disappearing during inspection is benign.
        result = self.shell(['repair_prove_offline'], script, values)
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_offline_postmaster_is_required_even_with_inactive_units(self):
        pg = self.pg_fixture()
        (pg / 'postmaster.pid').write_text('123\n')
        result = self.shell(['repair_prove_offline'], 'repair_prove_offline', {'PGDATA': pg, 'PG_BIN': self.root, 'DB_UID': os.getuid()})
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('postmaster', result.stderr)


if __name__ == '__main__':
    unittest.main()
