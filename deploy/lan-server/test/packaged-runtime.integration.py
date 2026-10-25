#!/usr/bin/python3
"""Real runtime/PG/TLS/symlink proof, ONLY inside a fresh disposable container.

Mount a canonical or extracted package runtime read-only at /runtime, optionally
its independently pinned Node at /official-node, and invoke this file explicitly.
This is NOT physical-host/systemd/polkit/LAN-isolation proof or an installer bypass.
--startup-only characterizes the old package's silent symlink startup failure.
No credentials or pairing codes are printed or saved in reports.
"""
import argparse
import grp
import hashlib
import ipaddress
import json
import os
from pathlib import Path
import pwd
import re
import ssl
import subprocess
import time
import urllib.error
import urllib.request

PG = Path('/usr/lib/postgresql/16/bin')
ROOT = Path('/fixture')
CONFIG = ROOT / 'config'
SOCKET = ROOT / 'socket'
APP_RUNTIME = Path('/run/little-game-hub-app')
DATA = ROOT / 'pg'
RUNTIME = Path('/runtime')
NODE = RUNTIME / 'node/bin/node'
if not NODE.is_file():
    NODE = Path('/official-node')
PINNED_NODE_SHA256 = '94efd062ed066c1a0b332e18249859c905e920eeada5df55d24c99b919629a90'
ENV = {'PATH': '/usr/sbin:/usr/bin:/sbin:/bin', 'HOME': '/nonexistent', 'LANG': 'C.UTF-8', 'NODE_ENV': 'production'}


def command(argv, *, identity=None, check=True, timeout=40):
    kwargs = {}
    if identity:
        kwargs = {'user': identity.pw_uid, 'group': identity.pw_gid,
                  'extra_groups': os.getgrouplist(identity.pw_name, identity.pw_gid)}
    result = subprocess.run([str(arg) for arg in argv], env=ENV, capture_output=True, text=True,
                            timeout=timeout, **kwargs)
    if check and result.returncode:
        # stdout may contain an ephemeral pairing code; never put it in diagnostics.
        raise AssertionError(f'{Path(str(argv[0])).name} exited {result.returncode}: {result.stderr[-4000:]}')
    return result


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def identity_snapshot():
    result = {}
    for path in sorted(CONFIG.iterdir()):
        info = path.stat()
        result[path.name] = (digest(path), info.st_mode, info.st_uid, info.st_gid, info.st_nlink)
    return result


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--startup-only', action='store_true')
    options = parser.parse_args()
    assert os.geteuid() == 0 and Path('/.dockerenv').is_file(), 'disposable container root only; never run on a host'
    assert not ROOT.exists(), 'requires a fresh disposable container'
    assert not os.path.lexists(APP_RUNTIME), 'refuse an existing application runtime directory'
    assert RUNTIME.is_dir() and NODE.is_file() and digest(NODE) == PINNED_NODE_SHA256
    try:
        pwd.getpwnam('lghproof')
    except KeyError:
        pass
    else:
        raise AssertionError('refusing an existing proof account')
    interfaces = json.loads(command(['ip', '-j', '-4', 'address', 'show']).stdout)
    selected = None
    private_ranges = tuple(ipaddress.ip_network(n) for n in ('10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16'))
    for interface in interfaces:
        for address in interface.get('addr_info', []):
            ip = ipaddress.ip_address(address['local'])
            if address.get('scope') == 'global' and any(ip in network for network in private_ranges):
                selected = (interface['ifname'], str(ip), str(ipaddress.ip_network(f'{ip}/{address["prefixlen"]}', strict=False)))
                break
        if selected:
            break
    assert selected, 'fixture requires a private container interface, not host networking or a public IP'
    name, address, subnet = selected
    command(['groupadd', '--system', 'lghproof'])
    command(['useradd', '--system', '--gid', 'lghproof', '--home-dir', '/nonexistent', '--shell', '/usr/sbin/nologin', 'lghproof'])
    command(['usermod', '--append', '--groups', 'lghproof', 'postgres'])
    app = pwd.getpwnam('lghproof')
    postgres = pwd.getpwnam('postgres')
    group = grp.getgrnam('lghproof').gr_gid
    ROOT.mkdir(mode=0o755)
    CONFIG.mkdir(mode=0o750)
    os.chown(CONFIG, 0, group)
    certificate, private_key = CONFIG / 'server.crt', CONFIG / 'server.key'
    hash_key, config_path = CONFIG / 'credential-hash.key', CONFIG / 'server.json'
    command(['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-sha256', '-nodes', '-days', '1',
             '-subj', f'/CN={address}', '-addext', f'subjectAltName=IP:{address}',
             '-keyout', private_key, '-out', certificate])
    hash_key.write_bytes(os.urandom(32))
    config = {
        'schemaVersion': 1, 'mode': 'production-lan', 'serverName': 'Disposable runtime proof',
        'network': {'interfaceName': name, 'bindAddress': address, 'allowedSubnet': subnet,
                    'port': 8443, 'allowedOrigin': f'https://{address}:8443'},
        'tls': {'certificateFile': str(certificate), 'privateKeyFile': str(private_key)},
        'secrets': {'credentialHashKeyFile': str(hash_key)},
        'database': {'socketDirectory': str(SOCKET), 'port': 55432, 'database': 'lghproof', 'user': 'lghproof',
                     'maxConnections': 4, 'connectTimeoutMs': 2000, 'queryTimeoutMs': 5000},
    }
    config_path.write_text(json.dumps(config))
    for path in CONFIG.iterdir():
        os.chown(path, app.pw_uid, group)
        path.chmod(0o644 if path == certificate else 0o600)
    before = identity_snapshot()
    validator = RUNTIME / 'server/dist/src/repair-check-cli.js'
    files_result = None
    if not options.startup_only:
        assert validator.is_file(), 'corrected runtime must include trusted repair validator'
        files_result = json.loads(command([NODE, validator, 'files', '--config', config_path], identity=app).stdout)
        assert files_result['mode'] == 'files' and files_result['databaseReady'] is None
        assert files_result['config'] == config
        assert not SOCKET.exists(), 'read-only validation must not create a runtime socket'
        assert identity_snapshot() == before
        stopped = command([NODE, validator, 'ready', '--config', config_path], identity=app, check=False)
        assert stopped.returncode == 1 and not stopped.stdout and 'socket directory is unavailable' in stopped.stderr
    DATA.mkdir(mode=0o700)
    os.chown(DATA, postgres.pw_uid, postgres.pw_gid)
    SOCKET.mkdir(mode=0o770)
    os.chown(SOCKET, postgres.pw_uid, group)
    # Direct CLI fixture substitutes only systemd's owned RuntimeDirectory.
    # Keep the production fixed-path/owner/mode guard intact.
    APP_RUNTIME.mkdir(mode=0o700)
    APP_RUNTIME.chmod(0o700)
    os.chown(APP_RUNTIME, app.pw_uid, group)
    pg_log = ROOT / 'postgresql.log'
    pg_log.touch(mode=0o600)
    os.chown(pg_log, postgres.pw_uid, postgres.pw_gid)
    command([PG / 'initdb', '-D', DATA, '--no-locale', '--encoding=UTF8', '--auth-local=peer', '--auth-host=reject'], identity=postgres)
    app_process = None
    pg_started = False
    server_log = ROOT / 'server.log'
    server_output = None
    try:
        command([PG / 'pg_ctl', '-D', DATA, '-l', pg_log, '-o',
                 f'-p 55432 -k {SOCKET} -c listen_addresses= -c unix_socket_group=lghproof -c unix_socket_permissions=0770',
                 '-w', 'start'], identity=postgres)
        pg_started = True
        command([PG / 'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-h', SOCKET, '-p', '55432', '-d', 'postgres',
                 '-c', 'CREATE ROLE lghproof LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS'], identity=postgres)
        command([PG / 'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-h', SOCKET, '-p', '55432', '-d', 'postgres',
                 '-c', 'CREATE DATABASE lghproof OWNER lghproof'], identity=postgres)
        schema_code = '''import { applySchema } from '/runtime/server/dist/src/schema.js';
import { createProductionPool } from '/runtime/server/dist/src/database.js';
const pool = createProductionPool(JSON.parse(process.argv[1]));
try { await applySchema(pool); } finally { await pool.end(); }
'''
        command([NODE, '--input-type=module', '-e', schema_code, json.dumps(config['database'])], identity=app)
        if not options.startup_only:
            assert files_result is not None
            ready = json.loads(command([NODE, validator, 'ready', '--config', config_path], identity=app).stdout)
            assert ready['databaseReady'] is True and ready['config'] == config
            assert ready['certificatePin'] == files_result['certificatePin']
        current = ROOT / 'current'
        current.symlink_to(RUNTIME, target_is_directory=True)
        server_output = server_log.open('wb')
        app_process = subprocess.Popen([str(NODE), str(current / 'server/dist/src/cli.js'), 'start',
                                        '--config', str(config_path), '--acknowledgement', 'I_ACKNOWLEDGE_PRIVATE_LAN_LISTENING'],
                                       env=ENV, user=app.pw_uid, group=group, extra_groups=[group],
                                       stdin=subprocess.DEVNULL, stdout=server_output, stderr=subprocess.STDOUT,
                                       start_new_session=True)
        context = ssl.create_default_context(cafile=str(certificate))
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), urllib.request.HTTPSHandler(context=context))
        deadline = time.monotonic() + 25
        response = None
        while time.monotonic() < deadline:
            if app_process.poll() is not None:
                raise AssertionError(f'symlinked server exited with status {app_process.returncode} before readiness')
            try:
                with opener.open(f'https://{address}:8443/readyz', timeout=1) as stream:
                    response = json.load(stream)
                if response.get('status') == 'ready':
                    break
            except (OSError, urllib.error.URLError):
                pass
            time.sleep(0.2)
        assert response and response['status'] == 'ready', 'actual certificate-verified HTTPS readiness required'
        paired = command([NODE, current / 'server/dist/src/admin-cli.js', 'pair', '--config', config_path,
                          '--display-name', 'Disposable proof', '--acknowledgement', 'I_ACKNOWLEDGE_LOCAL_PAIRING_CODE'], identity=app)
        issued = json.loads(paired.stdout)
        assert issued.get('event') == 'pairing-issued' and isinstance(issued.get('pairingCode'), str)
        assert re.fullmatch(r'pair_[A-Za-z0-9_-]{43}', issued['pairingCode'])
        private_devices_verified = False
        if not options.startup_only:
            reader = current / 'server/dist/src/device-status-cli.js'
            assert reader.is_file(), 'corrected runtime must contain the fixed private reader'
            assert (APP_RUNTIME / 'devices.sock').stat().st_mode & 0o777 == 0o600
            snapshot = json.loads(command([NODE, reader], identity=app).stdout)
            assert snapshot['version'] == 1 and snapshot['devices'] == [] and snapshot['truncated'] is False
            root_read = command([NODE, reader], check=False)
            assert root_read.returncode == 1 and not root_read.stdout, 'reader must reject root invocation'
            # Exercise the real Android-shaped HTTPS activity path, not just a
            # WebSocket or a saved credential. Secrets stay in memory only.
            request = urllib.request.Request(f'https://{address}:8443/v1/pairings/redeem',
                data=json.dumps({'pairingCode': issued['pairingCode'], 'deviceLabel': 'Synthetic tablet'}).encode(),
                headers={'Content-Type': 'application/json', 'Origin': f'https://{address}:8443'}, method='POST')
            with opener.open(request, timeout=5) as stream:
                identity = json.load(stream)
            assert 'deviceCredential' in identity and 'sessionToken' in identity
            snapshot = json.loads(command([NODE, reader], identity=app).stdout)
            assert len(snapshot['devices']) == 1
            device = snapshot['devices'][0]
            assert set(device) == {'name', 'playerName', 'paired', 'connectionStatus', 'connections', 'lastSeenAt', 'lastRequestAt'}
            assert device['paired'] is True and device['name'] == 'Synthetic tablet'
            assert device['connectionStatus'] == 'recently-active' and device['connections'] == 0
            assert device['lastRequestAt'] is not None
            private_devices_verified = True
            identity.clear()
        assert identity_snapshot() == before, 'runtime startup/pairing must preserve original configuration and identities'
        app_process.terminate()
        app_process.wait(timeout=20)
        assert app_process.returncode == 0, 'normal SIGTERM must close the real CLI cleanly'
        if private_devices_verified:
            assert not os.path.lexists(APP_RUNTIME / 'devices.sock'), 'normal shutdown must remove the private socket'
            stopped_devices = command([NODE, reader], identity=app, check=False)
            assert stopped_devices.returncode == 1 and not stopped_devices.stdout, 'stopped reader must not imply an empty roster'
        summary = {'runtimeCliSha256': digest(RUNTIME / 'server/dist/src/cli.js'),
                   'pinnedNodeSha256': digest(NODE), 'postgresql': command([PG / 'postgres', '--version']).stdout.strip(),
                   'fixture': 'real private-interface Docker PostgreSQL/TLS/Node; NOT supported physical-host/systemd/polkit/phone proof',
                   'configOnlyReviewWithoutSocket': not options.startup_only,
                   'stoppedReadyRefused': not options.startup_only, 'realDatabaseReadiness': True,
                   'symlinkedServerHttpsReady': True, 'symlinkedLocalPairingCreated': True,
                   'privateDevicesHttpsActivityAndStoppedBoundary': private_devices_verified,
                   'configIdentityBytesAndMetadataPreserved': True, 'gracefulSigtermExit': app_process.returncode}
        print(json.dumps(summary, indent=2))
    finally:
        if app_process is not None and app_process.poll() is None:
            app_process.terminate()
            try:
                app_process.wait(timeout=20)
            except subprocess.TimeoutExpired:
                app_process.kill()
                app_process.wait(timeout=5)
        if server_output is not None:
            server_output.close()
        if pg_started:
            command([PG / 'pg_ctl', '-D', DATA, '-m', 'fast', '-w', 'stop'], identity=postgres, check=False)


if __name__ == '__main__':
    main()
