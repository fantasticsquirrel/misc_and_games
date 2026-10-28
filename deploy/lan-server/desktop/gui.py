#!/usr/bin/python3
"""Normal-user GTK3 host panel; only the installed polkit helper is privileged.

The backend and state controller intentionally import no GTK. Tests may explicitly
inject a backend when constructing the window; production has no fake-mode switch.
No pairing secrets, output history, credentials or configuration are written to disk.
"""
from __future__ import annotations

import base64
import copy
from datetime import datetime, timezone
import ipaddress
import html
import json
import os
import re
import selectors
import stat
from pathlib import Path
import subprocess
import sys
import threading
import time
import unicodedata

OPERATIONS = ('preview', 'setup', 'repair', 'start', 'stop', 'restart', 'status', 'doctor', 'logs', 'pair', 'devices', 'pairing-requests', 'pairing-approve', 'pairing-deny')
DEVICE_SNAPSHOT_TTL = 30
MAX_OUTPUT = 256 * 1024
MAX_INPUT = 16 * 1024
REPAIR_ACK = 'I_ACKNOWLEDGE_REPAIR_ON_ORIGINAL_HOST_PRESERVING_EXISTING_DATA_AND_IDENTITIES'
REPAIR_SOURCE = 'd436cbf3137cc786ca12f1aa7be68136ba9c7dd1'
REPAIR_RELEASE = '0.1.14-ae087c077ef8d0b8'
REPAIR_FIELDS = frozenset(('sourceRevision', 'hostFingerprint', 'inputFingerprint',
                           'certificatePin', 'applicationService', 'databaseService'))
SERVICE_STATES = frozenset(('inactive', 'active', 'activating', 'deactivating', 'failed', 'reloading'))
REPAIR_DISCLOSURE = (
    'Confirm this is the original computer, not a copied or moved installation. '
    'Repair preserves the existing database, saved games, configuration, TLS keys/certificate, '
    'hash-key / pairing identities and existing backups. It stops services, saves a recovery snapshot, '
    'installs the corrected release and rebuilds missing management metadata with a new current-host binding. '
    'The missing historical machine-ID binding cannot be recovered: this tool cannot cryptographically prove '
    'the historical machine identity. You are confirming the original computer yourself. '
    'Connected players will be interrupted. No prerequisite provisioning or fresh database setup is permitted.')


class HostError(Exception):
    def __init__(self, message, *, details=''):
        super().__init__(message)
        # Preserve only bounded/redacted operation output, never a previous
        # operation's history or an unredacted pairing response.
        self.details = redact(details)[:MAX_OUTPUT]


class AuthCancelled(HostError):
    pass


def redact(text):
    return re.sub(r'(?:pair|req)_[A-Za-z0-9_-]+', '[pairing code removed]', str(text))


def plain(value, name, maximum=256):
    if not isinstance(value, str) or not value or len(value) > maximum or any(ord(c) < 32 or ord(c) == 127 for c in value):
        raise HostError(f'Invalid {name} in the host response.')
    return value


def valid_pin(value):
    return (type(value) is str and re.fullmatch(r'sha256/[A-Za-z0-9+/]{43}=', value) is not None
            and base64.b64encode(base64.b64decode(value[7:], validate=True)).decode('ascii') == value[7:])


def validate_preview(value):
    if not isinstance(value, dict):
        raise HostError('The host returned no reviewable setup preview.')
    fields = ('operation', 'releaseId', 'installedReleaseId', 'bindAddress', 'interfaceName',
              'allowedSubnet', 'gateway', 'port', 'serverName', 'missingPrerequisites')
    is_repair = value.get('operation') == 'repair'
    if set(value) != set(fields) | ({'repair'} if is_repair else set()):
        raise HostError('The setup preview has missing or unexpected fields. Check the installed helper version.')
    value = copy.deepcopy(value)
    if value['operation'] not in ('install', 'update', 'current', 'repair'):
        raise HostError('Unknown setup operation.')
    for key in ('releaseId', 'bindAddress', 'interfaceName', 'allowedSubnet', 'gateway', 'serverName'):
        plain(value[key], key)
    if value['installedReleaseId'] is not None:
        plain(value['installedReleaseId'], 'installed release')
    if (value['operation'] == 'install') != (value['installedReleaseId'] is None):
        raise HostError('Inconsistent installed release in the preview.')
    if value['operation'] == 'current' and value['installedReleaseId'] != value['releaseId']:
        raise HostError('The current release does not match the installed release.')
    try:
        address = ipaddress.IPv4Address(value['bindAddress'])
        network = ipaddress.IPv4Network(value['allowedSubnet'])
        gateway = ipaddress.IPv4Address(value['gateway'])
        if address not in network or gateway not in network or address.is_loopback or address.is_unspecified or address.is_multicast or address.is_link_local:
            raise ValueError()
    except ValueError:
        raise HostError('The preview does not describe a usable physical IPv4 LAN.') from None
    if type(value['port']) is not int or not 1 <= value['port'] <= 65535:
        raise HostError('Invalid HTTPS port in the preview.')
    packages = value['missingPrerequisites']
    if not isinstance(packages, list) or len(packages) > 100:
        raise HostError('Invalid prerequisite list in the preview.')
    for package in packages:
        plain(package, 'prerequisite package', 100)
        if not re.fullmatch(r'[a-z0-9][a-z0-9+.:~-]*', package):
            raise HostError('Invalid prerequisite package name.')
    if is_repair:
        repair = value['repair']
        if type(repair) is not dict or set(repair) != REPAIR_FIELDS:
            raise HostError('The repair preview has missing or unexpected fields.')
        if (value['installedReleaseId'] != REPAIR_RELEASE or packages
                or not re.fullmatch(r'[0-9]+\.[0-9]+\.[0-9]+-[0-9a-f]{16}', value['releaseId'])):
            raise HostError('Repair requires the exact legacy release and no missing prerequisites.')
        if type(repair['sourceRevision']) is not str or repair['sourceRevision'] != REPAIR_SOURCE:
            raise HostError('Invalid legacy repair source revision.')
        for key in ('hostFingerprint', 'inputFingerprint'):
            if type(repair[key]) is not str or not re.fullmatch(r'[0-9a-f]{64}', repair[key]):
                raise HostError('Invalid reviewed repair fingerprint.')
        if not valid_pin(repair['certificatePin']):
            raise HostError('Invalid preserved certificate PIN in the repair preview.')
        for key in ('applicationService', 'databaseService'):
            if type(repair[key]) is not str or repair[key] not in SERVICE_STATES:
                raise HostError('The repair service state is indeterminate or invalid.')
    return value


def parse_status(output):
    labels = ('Database service', 'Application service', 'HTTPS readiness', 'Address', 'Port', 'Certificate PIN')
    values = {label: [] for label in labels}
    for line in output.splitlines():
        key, sep, value = line.strip().partition(':')
        if sep and key in values:
            values[key].append(value.strip())
    def one(key):
        return values[key][0] if len(values[key]) == 1 else ''
    db, app, https = one('Database service'), one('Application service'), one('HTTPS readiness')
    state = 'unknown'
    if db == app == 'active' and https == 'yes':
        state = 'ready'
    elif db == app == 'inactive':
        state = 'stopped'
    elif db or app or https:
        state = 'partial'
    address, port = one('Address'), one('Port')
    endpoint = ''
    try:
        ipaddress.IPv4Address(address)
        if port.isdecimal() and 1 <= int(port) <= 65535:
            endpoint = f'https://{address}:{port}'
    except ValueError:
        pass
    return dict(state=state, endpoint=endpoint, address=address, port=port,
                pin=one('Certificate PIN'), database=db or 'unknown', application=app or 'unknown', https=https or 'unknown')


def device_timestamp(value):
    if (type(value) is not str
            or not re.fullmatch(r'[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z', value)):
        raise HostError('Invalid device timestamp.')
    try:
        return datetime.fromisoformat(value.replace('Z', '+00:00')).timestamp()
    except ValueError:
        raise HostError('Invalid device timestamp.') from None


def parse_devices(value):
    if (type(value) is not dict or set(value) != {'version', 'observedAt', 'devices', 'truncated'}
            or type(value['version']) is not int or value['version'] != 1
            or type(value['truncated']) is not bool or type(value['devices']) is not list
            or len(value['devices']) > 200):
        raise HostError('The host returned an invalid device snapshot. Update the host and try again.')
    value = copy.deepcopy(value)
    observed = device_timestamp(value['observedAt'])
    if observed > time.time() + 5:
        raise HostError('The device snapshot time is in the future; current connections are unknown.')
    for row in value['devices']:
        if type(row) is not dict or set(row) != {'name', 'playerName', 'paired', 'connectionStatus', 'connections', 'lastSeenAt', 'lastRequestAt'}:
            raise HostError('Invalid device row.')
        for key, maximum in (('name', 64), ('playerName', 40)):
            if type(row[key]) is not str or not 1 <= len(row[key]) <= maximum:
                raise HostError('Invalid device display name.')
            row[key] = ''.join('\ufffd' if unicodedata.category(c).startswith('C') else c for c in row[key])
        if (type(row['paired']) is not bool or type(row['connections']) is not int
                or not 0 <= row['connections'] <= 10000
                or row['connectionStatus'] not in ('connected', 'recently-active', 'disconnected')
                or (row['connectionStatus'] == 'connected') != (row['connections'] > 0)
                or (not row['paired'] and row['connectionStatus'] != 'disconnected')
                or (row['connectionStatus'] == 'recently-active' and row['lastRequestAt'] is None)):
            raise HostError('Invalid device connection state.')
        device_timestamp(row['lastSeenAt'])
        if row['lastRequestAt'] is not None:
            device_timestamp(row['lastRequestAt'])
    return value


def device_view(snapshot, received_at, *, now=None, monotonic_now=None):
    """Display only observed socket evidence. Expiry never turns into 'offline'."""
    if snapshot is None:
        return 'Devices have not been checked. Current connections are unknown.', []
    now = time.time() if now is None else now
    monotonic_now = time.monotonic() if monotonic_now is None else monotonic_now
    observed = device_timestamp(snapshot['observedAt'])
    age = max(0, now - observed, monotonic_now - received_at)
    fresh = age < DEVICE_SNAPSHOT_TTL and observed <= now + 5
    captured = snapshot['observedAt'].replace('T', ' ').replace('.000Z', ' UTC').replace('Z', ' UTC')
    summary = f'Snapshot: {captured} · {int(age)} seconds ago.'
    if not fresh:
        summary += ' Out of date — current connections are unknown. Refresh Devices to check again.'
    elif not snapshot['devices']:
        summary += ' No paired or revoked devices were recorded at this check.'
    else:
        paired = sum(row['paired'] for row in snapshot['devices'])
        live = sum(row['connectionStatus'] == 'connected' for row in snapshot['devices'])
        recent = sum(row['connectionStatus'] == 'recently-active' and row['lastRequestAt'] is not None
                     and 0 <= now - device_timestamp(row['lastRequestAt']) < DEVICE_SNAPSHOT_TTL
                     for row in snapshot['devices'])
        summary += f' {paired} paired · {live} live-connected at check · {recent} recently active.'
    if snapshot['truncated']:
        summary += ' Showing a limited list; more devices are recorded on this host.'
    rows = []
    for row in snapshot['devices']:
        recent = (row['lastRequestAt'] is not None
                  and 0 <= now - device_timestamp(row['lastRequestAt']) < DEVICE_SNAPSHOT_TTL)
        connection = ('Current activity unknown — refresh' if not fresh else
                      f"Live connection at check ({row['connections']} WebSocket{'s' if row['connections'] != 1 else ''})"
                      if row['connectionStatus'] == 'connected' else
                      'Recently active (HTTPS; not a continuous connection)'
                      if row['connectionStatus'] == 'recently-active' and recent else
                      'No recent activity observed (not proof of offline)')
        last_seen = row['lastSeenAt'].replace('T', ' ').replace('.000Z', ' UTC').replace('Z', ' UTC')
        rows.append((row['name'], row['playerName'], 'Paired' if row['paired'] else 'Revoked', connection, last_seen))
    return summary, rows



PAIRING_ROW_FIELDS = frozenset(('requestId', 'displayName', 'deviceLabel', 'comparisonCode', 'expiresAt'))


def validate_pairing_row(value):
    if type(value) is not dict or set(value) != PAIRING_ROW_FIELDS:
        raise HostError('Invalid pending pairing request.')
    value = copy.deepcopy(value)
    if (type(value['requestId']) is not str
            or not re.fullmatch(r'[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}', value['requestId'])
            or type(value['comparisonCode']) is not str or not re.fullmatch(r'[0-9]{6}', value['comparisonCode'])):
        raise HostError('Invalid pending request identity or comparison code.')
    for key, maximum in (('displayName', 40), ('deviceLabel', 64)):
        text = value[key]
        if (type(text) is not str or not 1 <= len(text) <= maximum or text != text.strip()
                or text != unicodedata.normalize('NFKC', text)
                or any(unicodedata.category(c).startswith('C') for c in text)):
            raise HostError('Invalid pending request name.')
    device_timestamp(value['expiresAt'])
    return value


def parse_pairing_requests(value):
    if (type(value) is not dict or set(value) != {'schemaVersion', 'observedAt', 'requests'}
            or type(value['schemaVersion']) is not int or value['schemaVersion'] != 1
            or type(value['requests']) is not list or len(value['requests']) > 64):
        raise HostError('Invalid pending pairing snapshot. Update the host and refresh requests.')
    observed = device_timestamp(value['observedAt'])
    if observed > time.time() + 5:
        raise HostError('Pending pairing snapshot time is in the future.')
    rows = [validate_pairing_row(row) for row in value['requests']]
    if (len({row['requestId'] for row in rows}) != len(rows)
            or len({row['comparisonCode'] for row in rows}) != len(rows)
            or any(not observed < device_timestamp(row['expiresAt']) <= observed + 305 for row in rows)):
        raise HostError('Pending pairing snapshot is ambiguous or has invalid expiry.')
    return dict(schemaVersion=1, observedAt=value['observedAt'], requests=rows)


def parse_pairing_decision(value, operation):
    if (type(value) is not dict or set(value) != {'requestId', 'status'}
            or type(value['requestId']) is not str
            or not re.fullmatch(r'[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}', value['requestId'])
            or value['status'] != ('approved' if operation == 'pairing-approve' else 'denied')):
        raise HostError('The host did not acknowledge the exact pairing decision.')
    return copy.deepcopy(value)


def public_server_metadata(status):
    """Only freshly checked, non-secret public status may become a printout."""
    try:
        host, port, pin = status['address'], status['port'], status['pin']
        address = ipaddress.IPv4Address(host)
        if (status['state'] != 'ready' or str(address) != host
                or not any(address in ipaddress.IPv4Network(net) for net in ('10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16'))
                or type(port) is not str or not re.fullmatch(r'[1-9][0-9]{3,4}', port)
                or not 1024 <= int(port) <= 65535 or not valid_pin(pin)):
            raise ValueError()
        server_id = 'lgh_' + base64.urlsafe_b64encode(base64.b64decode(pin[7:], validate=True)).decode('ascii').rstrip('=')
        return dict(host=host, port=int(port), certificatePin=pin, serverId=server_id)
    except (KeyError, ValueError, TypeError):
        raise HostError('A ready host with verified public connection details is required. Refresh the host and try again.') from None


def server_qr_payload(metadata):
    # Revalidate even internal callers; never allow an arbitrary credential field.
    if type(metadata) is not dict or set(metadata) != {'host', 'port', 'certificatePin', 'serverId'}:
        raise HostError('Invalid public server QR metadata.')
    checked = public_server_metadata(dict(state='ready', address=metadata['host'], port=str(metadata['port']), pin=metadata['certificatePin']))
    if type(metadata['port']) is not int or checked != metadata:
        raise HostError('The public server identity does not match its certificate PIN.')
    return 'LGHSERVER1:' + json.dumps(checked, separators=(',', ':'), ensure_ascii=True)


def qr_matrix(payload):
    import qrcode
    qr = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_M, border=4, box_size=1)
    qr.add_data(payload, optimize=0)
    qr.make(fit=True)
    return qr.get_matrix()


def printable_server_svg(metadata):
    """Return public-only print content; saving requires the explicit Save action."""
    matrix = qr_matrix(server_qr_payload(metadata))
    size = len(matrix)
    scale, margin = 6, 30
    width = max(620, size * scale + margin * 2)
    top, height = 96, size * scale + 330
    left = (width - size * scale) // 2
    modules = ''.join(f'<rect x="{left+x*scale}" y="{top+y*scale}" width="{scale}" height="{scale}"/>'
                      for y, row in enumerate(matrix) for x, dark in enumerate(row) if dark)
    lines = [
        ('Little Game Hub — join this host', 34, 24),
        ('In the Game Hub Android app: Local network → Scan host QR code.', 65, 14),
        (f"Host: {metadata['host']}:{metadata['port']}", top+size*scale+28, 17),
        ('Join the same Wi-Fi / LAN and enter your name.', top+size*scale+54, 13),
        ('Compare the six-digit code with the host before approval.', top+size*scale+76, 13),
        ('Then enter the room code to join a game.', top+size*scale+98, 13),
        ('This QR contains no password. Keep the address and identity unchanged.', top+size*scale+132, 13),
        ('Reprint after an address, port or server-key change.', top+size*scale+154, 13),
        ('An expired certificate stops connections.', top+size*scale+176, 13),
    ]
    labels = ''.join(f'<text x="{width//2}" y="{y}" text-anchor="middle" font-family="sans-serif" font-size="{font}">{html.escape(text)}</text>' for text, y, font in lines)
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 {width} {height}"><rect width="100%" height="100%" fill="white"/><g fill="black">{modules}{labels}</g></svg>\n'


def admin_argv(operation):
    if operation not in OPERATIONS:
        raise HostError('Unknown host operation.')
    if operation == 'status':
        return ['/usr/bin/pkexec', '/usr/lib/little-game-hub-host/public-status']
    if operation in ('devices', 'pairing-requests'):
        return ['/usr/bin/pkexec', '/usr/lib/little-game-hub-host/local-view', operation]
    if operation == 'pair':
        return ['/usr/bin/pkexec', '/usr/lib/little-game-hub-host/device-admin', operation]
    return ['/usr/bin/pkexec', '/usr/lib/little-game-hub-host/admin', operation]


def validate_payload(operation, payload):
    admin_argv(operation)
    if not isinstance(payload, dict):
        raise HostError('Invalid request payload.')
    if operation == 'setup':
        if set(payload) != {'expectedPreview', 'allowPrerequisites'} or type(payload['allowPrerequisites']) is not bool:
            raise HostError('Setup needs a reviewed preview and explicit prerequisite permission.')
        value = dict(expectedPreview=validate_preview(payload['expectedPreview']), allowPrerequisites=payload['allowPrerequisites'])
        if value['expectedPreview']['operation'] == 'repair':
            raise HostError('Repair needs its separate original-computer confirmation, not setup permission.')
    elif operation == 'repair':
        if (set(payload) != {'expectedPreview', 'acknowledgement'}
                or type(payload['acknowledgement']) is not str or payload['acknowledgement'] != REPAIR_ACK):
            raise HostError('Repair needs the exact reviewed preview and original-computer acknowledgement.')
        value = dict(expectedPreview=validate_preview(payload['expectedPreview']), acknowledgement=payload['acknowledgement'])
        if value['expectedPreview']['operation'] != 'repair':
            raise HostError('Check this host for a repair preview first.')
    elif operation == 'pair':
        if set(payload) != {'displayName'}:
            raise HostError('Pairing needs a phone/player name.')
        value = {'displayName': plain(payload['displayName'], 'phone/player name', 64)}
        if not value['displayName'].strip():
            raise HostError('Enter a phone/player name.')
    elif operation in ('pairing-approve', 'pairing-deny'):
        if set(payload) != {'request'}:
            raise HostError('Choose one exact pending request before deciding.')
        value = {'request': validate_pairing_row(payload['request'])}
    elif payload:
        raise HostError('This operation does not accept arguments.')
    else:
        value = {}
    if len(json.dumps(value).encode('utf-8')) > MAX_INPUT:
        raise HostError('The request is too large.')
    return value


def decode_reply(operation, returncode, stdout, stderr):
    if returncode == 126:
        raise AuthCancelled('Administrator authorization was cancelled. No success has been verified; you can try again.')
    if len(stdout.encode('utf-8')) + len(stderr.encode('utf-8')) > MAX_OUTPUT:
        raise HostError('The helper response exceeded the safety limit. Host state is unknown; check again.')
    try:
        result = json.loads(stdout)
    except (ValueError, TypeError):
        raise HostError('The administrator helper did not return valid JSON. ' + redact(stderr)[:1000]) from None
    if not isinstance(result, dict) or type(result.get('ok')) is not bool or result.get('operation') != operation or not isinstance(result.get('output'), str):
        raise HostError('The administrator helper returned an invalid or mismatched response.')
    if returncode or not result['ok']:
        summary = redact(result.get('error') or f'Helper exit {returncode}')[:4000]
        details = result['output'] or stderr
        if not details.strip():
            details = (f'Operation: {operation}\n{summary}\n'
                       'The privileged helper returned no diagnostic output. '
                       'No successful result was verified; do not delete server data or keys to retry.')
        raise HostError(summary, details=details)
    if operation == 'preview':
        result['preview'] = validate_preview(result.get('preview'))
    elif operation == 'devices':
        result['devices'] = parse_devices(result.get('devices'))
    elif operation == 'pairing-requests':
        result['pairingRequests'] = parse_pairing_requests(result.get('pairingRequests'))
    elif operation in ('pairing-approve', 'pairing-deny'):
        result['pairingDecision'] = parse_pairing_decision(result.get('pairingDecision'), operation)
    return result


class AdminBackend:
    """Fixed argv, bounded pipes/time, no shell or interactive terminal input."""
    def run(self, operation, payload):
        argv = admin_argv(operation)
        data = json.dumps(validate_payload(operation, payload)).encode('utf-8')
        env = {key: os.environ[key] for key in ('DISPLAY', 'XAUTHORITY', 'WAYLAND_DISPLAY', 'XDG_RUNTIME_DIR', 'DBUS_SESSION_BUS_ADDRESS', 'LANG', 'LC_ALL', 'HOME', 'USER', 'LOGNAME') if key in os.environ}
        env['PATH'] = '/usr/sbin:/usr/bin:/sbin:/bin'
        process = subprocess.Popen(argv, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=env)
        # Install owns rollback and mutation deadlines. Never time out a repair
        # (or another mutation) at the outer authorization wrapper.
        # Preview may now include two bounded read-only children (preview and
        # status), plus time for the one system authorization dialog.
        deadline = (None if operation in ('setup', 'repair', 'start', 'stop', 'restart', 'pair', 'pairing-approve', 'pairing-deny')
                    else time.monotonic() + (300 if operation == 'preview' else 180))
        chunks = {'out': bytearray(), 'err': bytearray()}
        try:
            process.stdin.write(data)
            process.stdin.close()
            with selectors.DefaultSelector() as selector:
                selector.register(process.stdout, selectors.EVENT_READ, 'out')
                selector.register(process.stderr, selectors.EVENT_READ, 'err')
                total = 0
                while selector.get_map():
                    remaining = deadline - time.monotonic() if deadline is not None else None
                    if remaining is not None and remaining <= 0:
                        raise HostError('The helper timed out. A privileged operation may still be running; do not reinstall or delete data. Recheck the host before retrying.')
                    for key, _ in selector.select(min(remaining, 0.25) if remaining is not None else 0.25):
                        block = os.read(key.fileobj.fileno(), 8192)
                        if not block:
                            selector.unregister(key.fileobj)
                            continue
                        total += len(block)
                        if total > MAX_OUTPUT:
                            raise HostError('The helper output exceeded its limit. Host state is unknown; recheck before retrying.')
                        chunks[key.data].extend(block)
                try:
                    code = process.wait(timeout=max(0.01, deadline - time.monotonic()) if deadline is not None else None)
                except subprocess.TimeoutExpired:
                    raise HostError('The helper timed out; host state is unknown. Recheck before retrying.') from None
            return decode_reply(operation, code, chunks['out'].decode('utf-8', 'replace'), chunks['err'].decode('utf-8', 'replace'))
        finally:
            if process.poll() is None:
                # Only the wrapper is terminated, never signal a privileged process
                # group or claim that a privileged installation has been cancelled.
                process.kill()
                process.wait()
            for pipe in (process.stdin, process.stdout, process.stderr):
                pipe.close()


def parse_pairing(output):
    codes = re.findall(r'^\s*One-time pairing code: (pair_[A-Za-z0-9_-]+)\s*$', output, re.M)
    if len(codes) != 1:
        raise HostError('The helper did not return a recognizable one-time pairing code. Check the host and try again.')
    # The CLI emits an absolute UTC ISO expiry. Also accept a bounded relative
    # duration for tests/compatible helper versions; never show an unbounded code.
    absolute = re.search(r'The code expires at (\S+)', output)
    relative = re.search(r'Expires in (\d+) (seconds?|minutes?)', output, re.I)
    now = time.time()
    if absolute:
        try:
            date = datetime.fromisoformat(absolute[1].replace('Z', '+00:00'))
            if date.tzinfo is None:
                raise ValueError()
            expiry = date.timestamp()
        except ValueError:
            raise HostError('The pairing code expiry could not be verified.') from None
    elif relative:
        expiry = now + int(relative[1]) * (60 if relative[2].lower().startswith('minute') else 1)
    else:
        raise HostError('The pairing code expiry was missing. Request a new code.')
    if expiry <= now:
        raise HostError('The pairing code has already expired. Request a new code.')
    result = {'code': codes[0], 'expires': min(expiry, now + 600)}
    # Read all bootstrap details from this same authorized pairing response,
    # never a stale status panel or a second privileged status request.
    fields = {key: re.findall(r'^\s*' + label + r': ([^\r\n]+)$', output, re.M)
              for key, label in (('host', 'Server address'), ('port', 'Port'), ('certificatePin', 'Certificate PIN'))}
    if any(fields.values()):
        if any(len(values) != 1 for values in fields.values()):
            raise HostError('The pairing response has incomplete or ambiguous connection details. Request a new code.')
        host, port, pin = (fields[key][0].strip() for key in ('host', 'port', 'certificatePin'))
        try:
            address = ipaddress.IPv4Address(host)
            private = any(address in ipaddress.IPv4Network(network)
                          for network in ('10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16'))
            if (not private or str(address) != host or not re.fullmatch(r'[1-9][0-9]{3,4}', port)
                    or not 1024 <= int(port) <= 65535 or not valid_pin(pin)
                    or not re.fullmatch(r'pair_[A-Za-z0-9_-]{43}', codes[0]) or expiry > now + 900):
                raise ValueError()
        except (ValueError, TypeError):
            raise HostError('The pairing response has invalid connection details. Check the host and request a new code.') from None
        result.update(host=host, port=int(port), certificatePin=pin)
    return result


def pairing_payload(pairing):
    """Non-URL bootstrap, kept in memory only; no new authentication protocol."""
    if not all(key in pairing for key in ('host', 'port', 'certificatePin')):
        raise HostError('This older host response supports manual pairing only.')
    if pairing['expires'] <= time.time():
        raise HostError('The pairing code expired. Request a new code.')
    return 'LGHPAIR1:' + json.dumps({
        'host': pairing['host'], 'port': pairing['port'], 'certificatePin': pairing['certificatePin'],
        'pairingCode': pairing['code'],
        'expiresAt': datetime.fromtimestamp(pairing['expires'], timezone.utc).isoformat(timespec='milliseconds').replace('+00:00', 'Z'),
    }, separators=(',', ':'), ensure_ascii=True)


def pairing_matrix(pairing):
    # Use Ubuntu's local QR encoder. No image files, subprocesses or web service.
    import qrcode
    qr = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_M, border=4, box_size=1)
    qr.add_data(pairing_payload(pairing), optimize=0)
    qr.make(fit=True)
    return qr.get_matrix()


def pairing_display_matrix(pairing):
    # Pycairo alone does not provide the PyGObject draw-signal converter.
    # Check before connecting a GTK draw callback so a missing bridge uses
    # the existing manual fallback, rather than failing asynchronously.
    import gi
    gi.require_foreign('cairo')
    return pairing_matrix(pairing)


class Controller:
    """Single-flight state machine; only dispatch callbacks mutate completed UI state."""
    def __init__(self, backend, dispatch, changed, launch=None):
        self.backend, self.dispatch, self.changed = backend, dispatch, changed
        self.launch = launch or (lambda fn: threading.Thread(target=fn, daemon=False).start())
        self.busy = False
        self.operation = ''
        self.preview = None
        self.installed = False
        # A legacy repair preview is not a usable installation. Only a normal
        # manager readback after acknowledged repair can unlock host controls.
        self.repair_required = False
        self.repair_readback_pending = False
        self.status = parse_status('')
        self.message = 'Check this host to review setup. Nothing starts or changes automatically.'
        self.details = ''
        self.pairing = None
        self.devices = None
        self.devices_received_at = 0
        self.devices_message = ''
        self.pairing_requests = None
        self.pairing_requests_message = 'Requests have not been checked.'
        self.public_qr = None
        self.public_qr_requested = False

    def request_public_qr(self):
        if self.busy or not self.installed or self.repair_required:
            return False
        self.public_qr_requested = True
        if not self.request('status'):
            self.public_qr_requested = False
            return False
        return True

    def clear_pairing(self):
        self.pairing = None

    def request(self, operation, payload=None, confirmed=False):
        if self.busy:
            return False
        try:
            admin_argv(operation)
            payload = {} if payload is None else payload
            if operation == 'setup':
                if self.preview is None or self.preview['operation'] not in ('install', 'update'):
                    raise HostError('Check this host again before installing or updating.')
                if set(payload) != {'allowPrerequisites'} or type(payload['allowPrerequisites']) is not bool:
                    raise HostError('Review the prerequisite permission before setup.')
                if self.preview['missingPrerequisites'] and not payload['allowPrerequisites']:
                    raise HostError('Missing Ubuntu prerequisites need your separate permission below.')
                payload = dict(expectedPreview=copy.deepcopy(self.preview), allowPrerequisites=payload['allowPrerequisites'])
            elif operation == 'repair':
                if self.preview is None or self.preview['operation'] != 'repair':
                    raise HostError('Check this host again for a repair preview before repairing.')
                if type(payload) is not dict or payload or confirmed is not True:
                    raise HostError('Separately confirm repair on the original computer, preserving existing data and identities.')
                payload = dict(expectedPreview=copy.deepcopy(self.preview), acknowledgement=REPAIR_ACK)
            elif operation in ('start', 'stop', 'restart', 'pair', 'devices', 'pairing-requests', 'pairing-approve', 'pairing-deny') and not self.installed:
                raise HostError('Check and set up this host first.')
            if self.repair_required and operation in ('status', 'doctor', 'logs'):
                if operation != 'status' or not self.repair_readback_pending:
                    raise HostError('The old manager cannot read missing state. Review repair with Check host first.')
            if operation in ('stop', 'restart') and not confirmed:
                raise HostError(f'Confirm {operation} before interrupting connected players.')
            if operation in ('pairing-approve', 'pairing-deny'):
                if confirmed is not True or self.pairing_requests is None:
                    raise HostError('Refresh requests and explicitly confirm this decision first.')
                row = payload.get('request')
                if row not in self.pairing_requests['requests'] or device_timestamp(row['expiresAt']) <= time.time():
                    raise HostError('That request changed or expired. Refresh requests before deciding.')
            payload = validate_payload(operation, payload)
        except HostError as error:
            self.message = redact(error)
            self.changed()
            return False
        self.busy, self.operation = True, operation
        if operation in ('devices', 'setup', 'repair', 'start', 'stop', 'restart'):
            self.devices = None
            self.devices_message = ('Reading device activity — no password is needed in an active local desktop session.'
                                    if operation == 'devices' else 'Host state changed; refresh Devices to check connections.')
        self.clear_pairing()
        self.public_qr = None
        if operation != 'status':
            self.public_qr_requested = False
        if operation in ('setup', 'repair', 'start', 'stop', 'restart', 'pairing-requests', 'pairing-approve', 'pairing-deny'):
            self.pairing_requests = None
            self.pairing_requests_message = 'Refresh requests to see pending guests without a password in an active local desktop session. Approve and Deny still require administrator authorization.'
        self.preview = None
        if operation in ('setup', 'repair', 'start', 'stop', 'restart', 'status', 'preview'):
            self.status = parse_status('')
        self.message = ('Refreshing basic host status — no administrator password is needed for an active local desktop session.'
                        if operation == 'status' else
                        'Refreshing the read-only local view — no password is needed in an active local desktop session.'
                        if operation in ('devices', 'pairing-requests') else
                        f'{operation.capitalize()} in progress — Ubuntu may ask for administrator authorization.')
        self.changed()

        def work():
            result, status, error = None, None, None
            try:
                # Validate the injected seam too; it cannot bypass the protocol.
                result = decode_reply(operation, 0, json.dumps(self.backend.run(operation, payload)), '')
                if operation in ('setup', 'repair', 'start', 'stop', 'restart') or (operation == 'preview' and result['preview']['operation'] != 'repair' and result['preview']['installedReleaseId'] is not None):
                    # The helper reads status before its already-authorized
                    # process exits. Never launch a second password prompt or
                    # silently repeat a mutation if the readback is missing.
                    readback = result.get('status')
                    if not isinstance(readback, dict):
                        raise HostError('The helper did not include the status readback. Refresh to verify the host; do not repeat setup or repair.')
                    readback = decode_reply('status', 0, json.dumps(readback), '')
                    status = parse_status(readback['output'])
                elif operation == 'status':
                    status = parse_status(result['output'])
                if operation == 'repair' or (operation == 'status' and self.repair_readback_pending) or (operation == 'preview' and self.repair_required and result['preview']['operation'] != 'repair'):
                    if (status is None or status['database'] not in SERVICE_STATES
                            or status['application'] not in SERVICE_STATES or status['https'] not in ('yes', 'no')
                            or not status['endpoint'] or not valid_pin(status['pin'])):
                        raise HostError('The normal manager status readback after repair was incomplete. Refresh to verify before using host controls.')
                if operation == 'pair':
                    result = parse_pairing(result['output'])
                if operation == 'status' and self.public_qr_requested:
                    result['publicQr'] = public_server_metadata(status)
                if operation in ('pairing-approve', 'pairing-deny') and result['pairingDecision']['requestId'] != payload['request']['requestId']:
                    raise HostError('The pairing decision acknowledged a different request.')
            except Exception as exc:
                error = exc
            self.dispatch(lambda: self._complete(operation, result, status, error))
        self.launch(work)
        return True

    def _complete(self, operation, result, status, error):
        self.busy = False
        if error is not None:
            self.public_qr_requested = False
            if operation.startswith('pairing-'):
                self.pairing_requests = None
                self.pairing_requests_message = 'Pairing request check or decision was not verified. Refresh requests before retrying; do not assume a device was approved.'
                self.message = self.pairing_requests_message
                self.changed()
                return
            if operation == 'devices':
                self.devices = None
                self.devices_message = ('Device authorization was cancelled. Current activity is unknown; use Refresh Devices to retry.'
                                        if isinstance(error, AuthCancelled) else
                                        'Device snapshot unavailable. Current activity is unknown. Start or update the host if needed, then use Refresh Devices.')
                self.message = self.devices_message
                self.changed()
                return
            if operation == 'repair' and result is not None:
                # Mutation succeeded, readback did not. Retry only the readback,
                # never silently repeat a repair or enable lifecycle controls.
                self.repair_readback_pending = True
            self.status = parse_status('')
            self.preview = None
            self.clear_pairing()
            prefix = 'Authorization cancelled. ' if isinstance(error, AuthCancelled) else 'Could not verify the host. '
            self.message = prefix + redact(error)[:4000] + ' Use Check host / Refresh to retry safely.'
            self.details = redact(getattr(error, 'details', '') or str(error) or 'The operation failed without diagnostic output.')[:MAX_OUTPUT]
        else:
            if status is not None:
                self.status = status
                if status['state'] != 'ready':
                    self.pairing_requests = None
                    self.pairing_requests_message = 'Host readiness is not verified. Refresh requests when the host is ready.'
                    self.devices = None
                    self.devices_message = 'Host readiness is not verified. Current device activity is unknown; refresh Devices when the host is running.'
            if operation == 'preview':
                self.preview = result['preview']
                self.repair_required = self.preview['operation'] == 'repair'
                self.repair_readback_pending = False
                self.installed = not self.repair_required and self.preview['installedReleaseId'] is not None
                self.message = ('Review repair on the original computer below. No services were changed and normal host controls remain unavailable.'
                                if self.repair_required else 'Review the detected network and setup changes below.'
                                if self.preview['operation'] != 'current' else 'This release is already installed. Service state was checked, not changed.')
            elif operation == 'pair':
                self.pairing = result
                self.message = 'A one-time code is shown only in the pairing dialog.'
            elif operation == 'pairing-requests':
                self.pairing_requests = result['pairingRequests']
                self.pairing_requests_message = 'Compare the six-digit code on the guest phone before approving. Names alone do not identify a device.'
                self.message = 'Pending guest requests checked. Nothing was approved automatically.'
            elif operation in ('pairing-approve', 'pairing-deny'):
                self.pairing_requests_message = ('This exact request was approved. Only its requesting device can finish pairing.' if operation == 'pairing-approve' else 'This exact request was denied.') + ' Refresh requests to check again.'
                self.message = self.pairing_requests_message
            elif operation == 'devices':
                self.devices = result['devices']
                self.devices_received_at = time.monotonic()
                self.devices_message = ''
                self.message = 'Private device snapshot loaded. This is a read-only check, not continuous monitoring.'
            elif operation in ('doctor', 'logs'):
                self.details = redact(result['output'])
                self.message = 'Diagnostics loaded.' if operation == 'doctor' else 'Recent logs loaded (pairing codes removed).'
            else:
                if operation in ('setup', 'repair') or (operation == 'status' and self.repair_readback_pending):
                    self.installed = True
                    self.repair_required = False
                    self.repair_readback_pending = False
                self.message = {'ready': 'HTTPS is ready and both services are active.',
                                'stopped': 'The host services are stopped.',
                                'partial': 'The host is only partially running. Review diagnostics before connecting.',
                                'unknown': 'Readiness is unknown. Refresh or run diagnostics.'}[self.status['state']]
        if operation == 'status' and error is None and self.public_qr_requested:
            self.public_qr = result['publicQr']
            self.public_qr_requested = False
        self.changed()


def _legacy_template():
    path = '/usr/lib/little-game-hub-host/legacy-terminal.desktop'
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    try:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or info.st_uid != 0 or info.st_mode & 0o022 or info.st_nlink != 1:
            raise HostError('The installed legacy launcher template is not trusted.')
        data = os.read(fd, 16385)
        if len(data) > 16384 or not data:
            raise HostError('The legacy launcher template has an invalid size.')
        return data
    finally:
        os.close(fd)


def launcher_migration(home=None, *, replace=False):
    """Remove only the exact packaged legacy shortcut, after explicit UI consent.

    Directory-fd traversal avoids following .local/share/applications symlinks.
    Missing, unfamiliar or unsafe user files remain untouched. No server files or
    data are accessed. Removing this obsolete entry leaves the distinct system
    graphical launcher available; its desktop ID cannot be shadowed by this file.
    """
    home = Path.home() if home is None else Path(home)
    if not home.is_absolute():
        return 'unsafe'
    handles = []
    try:
        # Home itself and every user-owned directory traversed must be private
        # against other users. Do not use resolve(), which would follow links.
        fd = os.open(str(home), os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        handles.append(fd)
        for component in ('', '.local', 'share', 'applications'):
            if component:
                fd = os.open(component, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=fd)
                handles.append(fd)
            info = os.fstat(fd)
            if info.st_uid != os.getuid() or info.st_mode & 0o022:
                return 'unsafe'
        name = 'little-game-hub-host.desktop'
        target = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=fd)
        handles.append(target)
        info = os.fstat(target)
        if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or info.st_nlink != 1 or info.st_mode & 0o022:
            return 'unsafe'
        try:
            template = _legacy_template()
        except (OSError, HostError):
            return 'unsafe'
        if os.read(target, 16385) != template:
            return 'unfamiliar'
        if not replace:
            return 'known'
        fresh = os.stat(name, dir_fd=fd, follow_symlinks=False)
        if (fresh.st_dev, fresh.st_ino, fresh.st_size, fresh.st_mtime_ns) != (info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns):
            return 'unsafe'
        os.unlink(name, dir_fd=fd)
        return 'replaced'
    except FileNotFoundError:
        return 'absent'
    except (OSError, HostError):
        return 'unsafe'
    finally:
        for fd in reversed(handles):
            os.close(fd)


def make_window(backend=None):
    """Construct actual native widgets; explicit backend injection is for tests only."""
    import gi
    gi.require_version('Gtk', '3.0')
    from gi.repository import Gtk, GLib, Pango, GdkPixbuf

    class HostWindow(Gtk.Window):
        def __init__(self):
            super().__init__(title='Little Game Hub Host')
            self.set_default_size(760, 780)
            self.set_size_request(600, 540)
            self.set_icon_name('network-server')
            self.connect('delete-event', self.on_close)
            self.connect('destroy', self.on_destroy)
            self.pair_dialog = None
            self.pair_timeout = None
            self.pair_qr_matrix = []
            self.public_qr_dialog = None
            self.request_signature = None
            self.request_decision_buttons = []
            self.devices_timeout = None
            self.buttons = {}
            self.controller = Controller(backend or AdminBackend(), self.dispatch, self.render)
            header = Gtk.HeaderBar(title='Little Game Hub', subtitle='Private LAN · Host controls', show_close_button=True)
            self.set_titlebar(header)
            scroll = Gtk.ScrolledWindow()
            scroll.set_policy(Gtk.PolicyType.NEVER, Gtk.PolicyType.AUTOMATIC)
            self.add(scroll)
            self.body = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=18, margin=24)
            scroll.add(self.body)
            self.label(self.body, 'Your games, on your network', large=True)
            self.label(self.body, 'Developer test release · Ubuntu 24.04 / Intel–AMD 64-bit\nLAN only. Not an internet service. Real Ubuntu and physical-phone validation are still required.')
            self.label(self.body, 'Basic Refresh, Refresh Devices and Refresh pairing requests need no password in an active local desktop session. Anyone using this unlocked desktop can see device names and pending comparison codes, but cannot approve a device from that read-only access. Creating one-time codes, approving or denying guests, setup, server controls and full diagnostics still require authorization. This app never receives your password or changes router/firewall settings.')
            box = self.section('Host status')
            self.state_label = self.label(box, 'Not checked', large=True)
            self.services_label = self.label(box, 'Database: unknown · Application: unknown · HTTPS: unknown')
            self.endpoint_label = self.label(box, '')
            self.endpoint_label.set_selectable(True)
            self.pin_label = self.label(box, '')
            self.pin_label.set_selectable(True)
            self.message_label = self.label(box, '')
            activity = Gtk.Box(spacing=10)
            self.activity = activity
            box.pack_start(activity, False, False, 0)
            self.spinner = Gtk.Spinner()
            activity.pack_start(self.spinner, False, False, 0)
            self.busy_label = self.label(activity, '')
            row = Gtk.Box(spacing=8)
            box.pack_start(row, False, False, 0)
            self.check_button = self.button(row, '_Check host / Set up', 'preview', primary=True)
            self.refresh_button = self.button(row, '_Refresh', 'status')
            self.review = self.section('Review setup')
            self.review_text = self.label(self.review, '')
            self.review_text.set_selectable(True)
            self.allow_prerequisites = Gtk.CheckButton.new_with_mnemonic('Allow installation of missing official _Ubuntu prerequisite packages')
            self.allow_prerequisites.get_child().set_line_wrap(True)
            self.allow_prerequisites.connect('toggled', lambda *_: self.render_setup_button())
            self.allow_prerequisites.get_accessible().set_name('Allow installation of missing official Ubuntu prerequisite packages')
            self.review.pack_start(self.allow_prerequisites, False, False, 0)
            self.setup_button = self.button(self.review, '_Install host', 'setup', primary=True)
            self.repair_button = self.button(self.review, '_Repair existing host…', 'repair', primary=True)
            self.controls = self.section('Server controls')
            self.label(self.controls, 'Start is always your choice. Stop and restart interrupt connected players.')
            row = Gtk.Box(spacing=8)
            self.controls.pack_start(row, False, False, 0)
            self.start_button = self.button(row, '_Start', 'start')
            self.stop_button = self.button(row, 'S_top…', 'stop')
            self.restart_button = self.button(row, 'R_estart…', 'restart')
            self.pair_button = self.button(row, '_Pair phone…', 'pair')
            self.printable_button = Gtk.Button.new_with_mnemonic('_Printable server QR…')
            self.printable_button.connect('clicked', lambda *_: self.controller.request_public_qr())
            self.controls.pack_start(self.printable_button, False, False, 0)
            self.requests_area = self.section('Guest pairing requests')
            self.label(self.requests_area, 'New guests scan the public printed QR in the Game Hub app. Refreshing this list needs no password on the active local desktop; names and comparison codes are visible here. Approve only after comparing the exact code on the guest phone. Approve and Deny still require Ubuntu administrator authorization. Nothing is approved or polled automatically.')
            self.requests_button = self.button(self.requests_area, 'Refresh pairing _requests…', 'pairing-requests')
            self.requests_summary = self.label(self.requests_area, '')
            self.requests_rows = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=12)
            self.requests_area.pack_start(self.requests_rows, False, False, 0)
            self.devices_area = self.section('Devices')
            self.label(self.devices_area, 'Paired means this host remembers the device. The Android app uses HTTPS requests: Recently active means a successful authenticated request in the last 30 seconds, not a continuous connection. Live connection means an authenticated WebSocket at the check. Last seen records observed activity, not proof that a device is online.')
            self.label(self.devices_area, 'Refresh Devices is read-only and needs no password on the active local desktop. Anyone using this unlocked desktop can see player/device names and activity; refresh does not unlock pairing or controls. Creating one-time pairing codes still needs a separate Ubuntu approval, which Ubuntu may retain briefly. Nothing polls automatically.')
            self.devices_button = self.button(self.devices_area, 'Refresh _Devices…', 'devices')
            self.devices_summary = self.label(self.devices_area, '')
            self.devices_store = Gtk.ListStore(str, str, str, str, str)
            self.devices_tree = Gtk.TreeView(model=self.devices_store)
            self.devices_tree.get_accessible().set_name('Private device connection snapshot')
            for index, title in enumerate(('Device', 'Player', 'Pairing', 'Connection at check', 'Last seen (UTC)')):
                renderer = Gtk.CellRendererText()
                column = Gtk.TreeViewColumn(title, renderer, text=index)
                column.set_resizable(True)
                self.devices_tree.append_column(column)
            self.devices_scroll = Gtk.ScrolledWindow()
            self.devices_scroll.set_policy(Gtk.PolicyType.AUTOMATIC, Gtk.PolicyType.AUTOMATIC)
            self.devices_scroll.set_min_content_height(140)
            self.devices_scroll.set_max_content_height(260)
            self.devices_scroll.add(self.devices_tree)
            self.devices_area.pack_start(self.devices_scroll, False, False, 0)
            diagnostics = self.section('Troubleshooting')
            row = Gtk.Box(spacing=8)
            diagnostics.pack_start(row, False, False, 0)
            self.button(row, '_Diagnostics', 'doctor')
            self.button(row, 'Recent _logs', 'logs')
            self.details = Gtk.TextView(editable=False, cursor_visible=True, wrap_mode=Gtk.WrapMode.WORD_CHAR)
            self.details.set_monospace(True)
            self.details.get_accessible().set_name('Diagnostics and recent logs, pairing codes removed')
            self.migration_area = self.section('App menu launcher')
            self.migration_label = self.label(self.migration_area, '')
            self.migration_button = Gtk.Button.new_with_mnemonic('_Replace old launcher…')
            self.migration_button.connect('clicked', self.replace_legacy_launcher)
            self.migration_area.pack_start(self.migration_button, False, False, 0)
            self.migration_state = launcher_migration()
            detail_scroll = Gtk.ScrolledWindow()
            detail_scroll.set_min_content_height(130)
            detail_scroll.set_policy(Gtk.PolicyType.NEVER, Gtk.PolicyType.AUTOMATIC)
            detail_scroll.add(self.details)
            diagnostics.pack_start(detail_scroll, True, True, 0)
            self.show_all()
            self.render()
            self.check_button.grab_focus()
            self.devices_timeout = GLib.timeout_add_seconds(1, self.tick_devices)

        def on_destroy(self, *_):
            if self.devices_timeout is not None:
                GLib.source_remove(self.devices_timeout)
                self.devices_timeout = None
            self.controller.devices = None
            self.controller.pairing_requests = None
            self.controller.public_qr = None
            if self.public_qr_dialog is not None:
                self.public_qr_dialog.destroy()
                self.public_qr_dialog = None
            self.devices_store.clear()
            if Gtk.main_level():
                Gtk.main_quit()

        def tick_devices(self):
            # Clock-only rendering: never calls pkexec, the server or network.
            self.render_devices()
            self.render_requests()
            return True

        def render_devices(self):
            c = self.controller
            summary, rows = device_view(c.devices, c.devices_received_at)
            self.devices_summary.set_text(c.devices_message or summary)
            # Gtk text attributes, never markup, for hostile client-supplied names.
            current = [tuple(row) for row in self.devices_store]
            if current != rows:
                self.devices_store.clear()
                for row in rows:
                    self.devices_store.append(row)
            self.devices_scroll.set_visible(bool(rows))

        def render_requests(self):
            c = self.controller
            self.requests_summary.set_text(c.pairing_requests_message)
            snapshot = c.pairing_requests
            signature = json.dumps(snapshot, sort_keys=True) if snapshot is not None else None
            if signature != self.request_signature:
                self.request_signature = signature
                for child in self.requests_rows.get_children():
                    child.destroy()
                self.request_decision_buttons = []
                if snapshot is not None and not snapshot['requests']:
                    self.label(self.requests_rows, 'No pending guests were present at this check. Refresh after a guest requests approval.')
                for row in snapshot['requests'] if snapshot else []:
                    box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=5)
                    self.requests_rows.pack_start(box, False, False, 0)
                    self.label(box, f"{row['displayName']} · {row['deviceLabel']}")
                    self.label(box, f"Compare on guest phone: {row['comparisonCode']} · expires {row['expiresAt']}")
                    buttons = Gtk.Box(spacing=8)
                    box.pack_start(buttons, False, False, 0)
                    for action, text in (('pairing-approve', '_Approve matching device…'), ('pairing-deny', '_Deny request…')):
                        button = Gtk.Button.new_with_mnemonic(text)
                        button.connect('clicked', lambda _button, selected=copy.deepcopy(row), operation=action: self.decide_pairing(operation, selected))
                        buttons.pack_start(button, False, False, 0)
                        self.request_decision_buttons.append((row['expiresAt'], button))
                self.requests_rows.show_all()
            for expiry, button in self.request_decision_buttons:
                fresh = device_timestamp(expiry) > time.time()
                button.set_sensitive(not c.busy and fresh and c.installed and not c.repair_required)
                button.set_tooltip_text(None if fresh else 'This request expired. Ask the guest to request again.')

        def decide_pairing(self, operation, row):
            if self.controller.busy:
                return
            approve = operation == 'pairing-approve'
            body = (f"Player: {row['displayName']}\nDevice: {row['deviceLabel']}\n\nComparison code: {row['comparisonCode']}\n\n"
                    + ('Look at the guest’s phone now. Approve only if it shows this exact six-digit code. This approves this single request, not everyone with the printed QR.'
                       if approve else 'Deny only this request. The guest may submit a new request later.'))
            if self.confirm('Approve this matching device?' if approve else 'Deny this pairing request?', body,
                            '_Approve matching device' if approve else '_Deny request'):
                self.controller.request(operation, {'request': row}, confirmed=True)

        def show_public_qr(self):
            metadata = copy.deepcopy(self.controller.public_qr)
            self.controller.public_qr = None
            try:
                matrix = qr_matrix(server_qr_payload(metadata))
            except (ImportError, HostError) as error:
                self.controller.message = 'Printable QR unavailable: ' + str(error)
                self.message_label.set_text(self.controller.message)
                return
            dialog = Gtk.Dialog(title='Reusable public server QR', transient_for=self, modal=True, destroy_with_parent=True)
            self.public_qr_dialog = dialog
            dialog.add_button('_Close', Gtk.ResponseType.CLOSE)
            dialog.add_button('_Save printable SVG…', Gtk.ResponseType.APPLY)
            dialog.set_default_response(Gtk.ResponseType.CLOSE)
            box = dialog.get_content_area()
            box.set_border_width(24)
            box.set_spacing(12)
            self.label(box, 'Print this QR once for guests to scan in the Game Hub Android app. It contains the server address and public identity, never a pairing password.')
            size, scale = len(matrix), 5
            pixels = bytearray()
            for row in matrix:
                line = b''.join((b'\0\0\0' if dark else b'\xff\xff\xff') * scale for dark in row)
                pixels.extend(line * scale)
            pixbuf = GdkPixbuf.Pixbuf.new_from_bytes(GLib.Bytes.new(bytes(pixels)), GdkPixbuf.Colorspace.RGB, False, 8,
                                                   size * scale, size * scale, size * scale * 3)
            image = Gtk.Image.new_from_pixbuf(pixbuf)
            image.get_accessible().set_name('Reusable public server QR, no password. Save printable SVG to print.')
            box.pack_start(image, False, False, 0)
            self.label(box, f"Server: {metadata['host']}:{metadata['port']}")
            self.label(box, 'Guests: join the same Wi-Fi / LAN → Game Hub app → Local network → Scan host QR code → enter your name. Compare the code on the host, approve, then enter the room code.')
            self.label(box, 'Reusable, not valid forever: reserve the existing IP address through your normal router setup. Reprint if the address, port or server key changes. Certificate expiry also stops connections. This app does not change network settings.')
            def response(_dialog, response_id):
                if response_id == Gtk.ResponseType.APPLY:
                    self.save_public_qr(metadata, dialog)
                else:
                    self.public_qr_dialog = None
                    dialog.destroy()
            dialog.connect('response', response)
            dialog.connect('delete-event', lambda *_: (response(dialog, Gtk.ResponseType.CLOSE) or True))
            dialog.show_all()

        def save_public_qr(self, metadata, parent):
            chooser = Gtk.FileChooserDialog(title='Save public server QR for printing', transient_for=parent,
                                            action=Gtk.FileChooserAction.SAVE)
            chooser.add_button('_Cancel', Gtk.ResponseType.CANCEL)
            chooser.add_button('_Save new SVG', Gtk.ResponseType.OK)
            chooser.set_current_name('game-hub-server-qr.svg')
            response = chooser.run()
            filename = chooser.get_filename() if response == Gtk.ResponseType.OK else None
            chooser.destroy()
            if not filename:
                return
            if not filename.lower().endswith('.svg'):
                filename += '.svg'
            try:
                content = printable_server_svg(metadata)
                fd = os.open(filename, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
                with os.fdopen(fd, 'w', encoding='utf-8') as stream:
                    stream.write(content)
            except (OSError, HostError, ImportError) as error:
                message = Gtk.MessageDialog(transient_for=parent, modal=True, buttons=Gtk.ButtonsType.OK,
                                            message_type=Gtk.MessageType.ERROR, text='The public QR was not saved.')
                message.format_secondary_text('Choose a new filename; existing files and links are never replaced. ' + str(error))
            else:
                message = Gtk.MessageDialog(transient_for=parent, modal=True, buttons=Gtk.ButtonsType.OK,
                                            message_type=Gtk.MessageType.INFO, text='Printable public QR saved.')
                message.format_secondary_text('Open the SVG in your usual browser or image viewer and print it. The file contains no pairing password.')
            message.run()
            message.destroy()

        def dispatch(self, fn):
            def idle():
                fn()
                return False
            GLib.idle_add(idle)

        def label(self, parent, text, large=False):
            label = Gtk.Label()
            label.set_text(text)
            label.set_xalign(0)
            label.set_line_wrap(True)
            label.set_line_wrap_mode(Pango.WrapMode.WORD_CHAR)
            label.set_max_width_chars(78)
            if large:
                attrs = Pango.AttrList()
                attrs.insert(Pango.attr_weight_new(Pango.Weight.BOLD))
                attrs.insert(Pango.attr_scale_new(1.2))
                label.set_attributes(attrs)
            parent.pack_start(label, False, False, 0)
            return label

        def section(self, title):
            box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=10)
            self.body.pack_start(box, False, False, 0)
            self.label(box, title, large=True)
            return box

        def button(self, parent, label, op, primary=False):
            button = Gtk.Button.new_with_mnemonic(label)
            button.set_size_request(-1, 36)
            button.get_accessible().set_name(label.replace('_', ''))
            button.connect('clicked', lambda *_: self.on_action(op))
            if primary:
                button.get_style_context().add_class('suggested-action')
            parent.pack_start(button, False, False, 0)
            self.buttons[op] = button
            return button

        def confirm(self, title, body, action):
            dialog = Gtk.MessageDialog(title=title, transient_for=self, modal=True, destroy_with_parent=True,
                                       message_type=Gtk.MessageType.WARNING, buttons=Gtk.ButtonsType.NONE, text=title)
            dialog.format_secondary_text(body)
            dialog.add_button('_Cancel', Gtk.ResponseType.CANCEL)
            dialog.add_button(action, Gtk.ResponseType.OK)
            dialog.set_default_response(Gtk.ResponseType.CANCEL)
            response = dialog.run()
            dialog.destroy()
            return response == Gtk.ResponseType.OK

        def on_close(self, *_):
            if self.controller.busy:
                reading = self.controller.operation in ('status', 'devices', 'pairing-requests')
                dialog = Gtk.MessageDialog(title='Operation in progress', transient_for=self, modal=True, message_type=Gtk.MessageType.WARNING,
                                           buttons=Gtk.ButtonsType.OK, text='A read-only refresh is still in progress' if reading else 'An administrator operation is still in progress')
                dialog.format_secondary_text('Wait for the bounded read-only check to finish. No pairing decision or server control was requested.' if reading else
                                             'Keep this window open until it finishes. Closing the panel cannot safely cancel a privileged installer. The operation may be waiting for Ubuntu authorization.')
                dialog.run()
                dialog.destroy()
                return True
            self.dismiss_pairing()
            return False

        def on_action(self, op):
            if self.controller.busy:
                return
            if op in ('stop', 'restart'):
                if not self.confirm(f'{op.capitalize()} the host?', 'Connected players will be interrupted. Saved data and pairing identities are preserved.', f'_{op.capitalize()} host'):
                    return
                self.controller.request(op, confirmed=True)
            elif op == 'setup':
                self.controller.request(op, {'allowPrerequisites': self.allow_prerequisites.get_active()})
            elif op == 'repair':
                if self.confirm('Repair this existing host?', REPAIR_DISCLOSURE, '_Repair this original host'):
                    self.controller.request(op, confirmed=True)
            elif op == 'pair':
                dialog = Gtk.Dialog(title='Pair a phone', transient_for=self, modal=True, destroy_with_parent=True)
                dialog.add_button('_Cancel', Gtk.ResponseType.CANCEL)
                dialog.add_button('_Create one-time code', Gtk.ResponseType.OK)
                dialog.set_default_response(Gtk.ResponseType.OK)
                content = dialog.get_content_area()
                content.set_border_width(18)
                content.set_spacing(12)
                self.label(content, 'Creating a code still requires a separate Ubuntu approval. Ubuntu may remember it briefly; anyone controlling this authorized window can create a code, and screen locking may not cancel that approval immediately.')
                label = self.label(content, 'Phone / player name (1–64 characters)')
                label.set_use_underline(True)
                entry = Gtk.Entry(max_length=64, activates_default=True)
                entry.get_accessible().set_name('Phone or player name')
                label.set_mnemonic_widget(entry)
                content.pack_start(entry, False, False, 0)
                dialog.show_all()
                entry.grab_focus()
                response = dialog.run()
                name = entry.get_text()
                entry.set_text('')
                dialog.destroy()
                if response == Gtk.ResponseType.OK:
                    self.controller.request(op, {'displayName': name})
            else:
                if op == 'preview':
                    self.allow_prerequisites.set_active(False)
                self.controller.request(op)

        def replace_legacy_launcher(self, *_):
            if self.controller.busy or self.migration_state != 'known':
                return
            if self.confirm('Replace the old terminal launcher?',
                            'Remove only your exact known old terminal app-menu shortcut so the installed graphical launcher can appear. Server releases, saved games and host data are not touched.', '_Replace old launcher'):
                self.migration_state = launcher_migration(replace=True)
                self.render()

        def render_setup_button(self):
            preview = self.controller.preview
            enabled = bool(preview and preview['operation'] in ('install', 'update') and not self.controller.busy)
            if preview and preview['missingPrerequisites'] and not self.allow_prerequisites.get_active():
                enabled = False
            self.setup_button.set_sensitive(enabled)
            self.repair_button.set_sensitive(bool(preview and preview['operation'] == 'repair' and not self.controller.busy))

        def render(self):
            c = self.controller
            self.migration_area.set_visible(self.migration_state != 'absent')
            self.migration_button.set_visible(self.migration_state == 'known')
            self.migration_button.set_sensitive(not c.busy)
            self.migration_label.set_text({
                'known': 'Your known old terminal shortcut is still present. Remove it only when you choose; Little Game Hub Host Setup remains available.',
                'replaced': 'The old terminal shortcut was removed. Use the installed graphical launcher, Little Game Hub Host Setup; the menu may need a moment to refresh.',
                'unfamiliar': 'A customized old user launcher was left untouched. Use Little Game Hub Host Setup for the graphical app; review the old shortcut separately if needed.',
                'unsafe': 'A user launcher or its directory could not be safely checked. No file was changed. Review your app-menu shortcuts if the old terminal launcher still appears.',
                'absent': ''}[self.migration_state])
            for button in self.buttons.values():
                button.set_sensitive(not c.busy)
            self.allow_prerequisites.set_sensitive(not c.busy)
            self.controls.set_visible(c.installed)
            self.devices_button.set_sensitive(not c.busy and c.installed and not c.repair_required)
            self.requests_button.set_sensitive(not c.busy and c.installed and not c.repair_required)
            self.printable_button.set_sensitive(not c.busy and c.installed and not c.repair_required)
            self.render_devices()
            self.render_requests()
            self.refresh_button.set_sensitive(not c.busy and (c.installed or c.repair_readback_pending))
            for op in ('doctor', 'logs'):
                self.buttons[op].set_sensitive(not c.busy and not c.repair_required)
            state = {'unknown': 'Readiness unknown' if c.installed else 'Not checked / not set up',
                     'ready': 'Ready on your LAN', 'stopped': 'Stopped', 'partial': 'Partially running — not ready'}[c.status['state']]
            self.state_label.set_text(state)
            self.services_label.set_text(f"Database: {c.status['database']} · Application: {c.status['application']} · HTTPS: {c.status['https']}")
            self.endpoint_label.set_text('HTTPS address: ' + c.status['endpoint'] if c.status['endpoint'] else '')
            self.pin_label.set_text('Certificate PIN: ' + c.status['pin'] if c.status['pin'] else '')
            self.endpoint_label.set_visible(bool(c.status['endpoint']))
            self.pin_label.set_visible(bool(c.status['pin']))
            self.activity.set_visible(c.busy)
            self.message_label.set_text(c.message)
            self.busy_label.set_text('Working… Keep this window open.' if c.busy else '')
            self.spinner.start() if c.busy else self.spinner.stop()
            self.details.get_buffer().set_text(c.details)
            preview = c.preview
            repairing = bool(preview and preview['operation'] == 'repair')
            self.setup_button.set_visible(not repairing)
            self.repair_button.set_visible(repairing)
            self.review.set_visible(bool(preview and preview['operation'] != 'current'))
            if preview:
                self.review_text.set_text(
                    f"Server: {preview['serverName']}\nPhysical interface: {preview['interfaceName']}\n"
                    f"Detected address: {preview['bindAddress']}\nAllowed LAN subnet: {preview['allowedSubnet']}\n"
                    f"Gateway: {preview['gateway']}\nHTTPS endpoint: https://{preview['bindAddress']}:{preview['port']}\n"
                    f"Installed release: {preview['installedReleaseId'] or 'None — new host'}\nIncluded release: {preview['releaseId']}\n"
                    + (REPAIR_DISCLOSURE + '\n'
                       + f"Observed services (not readiness): Database: {preview['repair']['databaseService']} · Application: {preview['repair']['applicationService']}\n"
                       + f"Preserved certificate PIN: {preview['repair']['certificatePin']}\n"
                       if repairing else 'Update preserves the existing database, saved games, TLS and pairing identity.\n'
                       if preview['operation'] == 'update' else 'Setup creates persistent database and TLS / pairing identity. Services are enabled at boot.\n')
                    + 'Missing official Ubuntu packages: ' + (', '.join(preview['missingPrerequisites']) or 'None')
                    + '\nThe helper rechecks this exact preview before making changes. Network or version changes require a new review.')
                self.allow_prerequisites.set_visible(not repairing and bool(preview['missingPrerequisites']))
                self.setup_button.set_label('_Update host' if preview['operation'] == 'update' else '_Install host')
                self.setup_button.get_accessible().set_name('Update host' if preview['operation'] == 'update' else 'Install host')
            self.render_setup_button()
            if c.pairing and self.pair_dialog is None:
                self.show_pairing()
            if c.public_qr and self.public_qr_dialog is None:
                self.show_public_qr()

        def show_pairing(self):
            pairing = self.controller.pairing
            dialog = Gtk.Dialog(title='Link a phone or tablet', transient_for=self, modal=True, destroy_with_parent=True)
            self.pair_dialog = dialog
            dialog.add_button('_Done — clear QR and code', Gtk.ResponseType.CLOSE)
            dialog.connect('response', lambda *_: self.dismiss_pairing())
            dialog.connect('delete-event', lambda *_: (self.dismiss_pairing() or True))
            dialog.set_default_size(620, 720)
            scroll = Gtk.ScrolledWindow()
            scroll.set_policy(Gtk.PolicyType.NEVER, Gtk.PolicyType.AUTOMATIC)
            dialog.get_content_area().pack_start(scroll, True, True, 0)
            box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL)
            scroll.add(box)
            box.set_border_width(24)
            box.set_spacing(14)
            self.label(box, '1. On the phone or tablet, open a game → Local network.\n2. Tap Scan host QR code and point its camera here.\n3. Check the server address on the phone, then tap Link this device.')
            try:
                self.pair_qr_matrix = pairing_display_matrix(pairing)
            except (ImportError, HostError):
                self.pair_qr_matrix = []
                self.label(box, 'QR scanning is unavailable in this host installation. Use the manual details below, or install the complete updated host package.')
            if self.pair_qr_matrix:
                qr = Gtk.DrawingArea()
                size = len(self.pair_qr_matrix) * 5
                qr.set_size_request(size, size)
                qr.set_halign(Gtk.Align.CENTER)
                qr.get_accessible().set_name('One-time device pairing QR code. Manual connection details are available below.')
                qr.connect('draw', self.draw_pairing_qr)
                box.pack_start(qr, False, False, 0)
                self.label(box, f"Server: {pairing['host']}:{pairing['port']}")
            manual = Gtk.Expander.new('Can’t scan? Enter these details on the phone instead')
            manual.set_expanded(not self.pair_qr_matrix)
            box.pack_start(manual, False, False, 0)
            manual_box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=8)
            manual.add(manual_box)
            if 'host' in pairing:
                for caption, value in (('Private IPv4 address', pairing['host']), ('HTTPS port', str(pairing['port'])),
                                       ('Certificate identity (SHA-256 PIN)', pairing['certificatePin'])):
                    detail = self.label(manual_box, f'{caption}: {value}')
                    detail.set_selectable(True)
            self.label(manual_box, 'One-time pairing code (not the certificate identity):')
            self.pair_code_label = self.label(manual_box, pairing['code'])
            self.pair_code_label.set_selectable(True)
            self.pair_code_label.get_accessible().set_name('One-time pairing code')
            self.pair_expiry_label = self.label(box, '')
            self.label(box, 'Scan only with your Game Hub app, on the same Wi-Fi / LAN. This QR links one device and expires in five minutes. Keep it private; it is not saved in logs. Done clears it here, but an unused code remains valid until it expires. Paired devices reconnect without another code.')
            dialog.show_all()
            def tick():
                pairing = self.controller.pairing
                if not pairing or pairing['expires'] <= time.time():
                    self.pair_timeout = None
                    self.dismiss_pairing()
                    self.controller.message = 'The one-time pairing code expired. Request a new code to pair a phone.'
                    self.render()
                    return False
                self.pair_expiry_label.set_text(f"Clears here in {max(1, int(pairing['expires'] - time.time()))} seconds.")
                return True
            if tick():
                self.pair_timeout = GLib.timeout_add_seconds(1, tick)
            dialog.get_widget_for_response(Gtk.ResponseType.CLOSE).grab_focus()

        def draw_pairing_qr(self, widget, context):
            matrix = self.pair_qr_matrix
            context.set_source_rgb(1, 1, 1)
            context.paint()
            if not matrix:
                return False
            size = len(matrix)
            unit = max(1, min(widget.get_allocated_width(), widget.get_allocated_height()) // size)
            left = (widget.get_allocated_width() - size * unit) // 2
            top = (widget.get_allocated_height() - size * unit) // 2
            context.set_source_rgb(0, 0, 0)
            for y, row in enumerate(matrix):
                for x, dark in enumerate(row):
                    if dark:
                        context.rectangle(left + x * unit, top + y * unit, unit, unit)
            context.fill()
            return False

        def dismiss_pairing(self):
            if self.pair_timeout:
                GLib.source_remove(self.pair_timeout)
                self.pair_timeout = None
            self.controller.clear_pairing()
            self.pair_qr_matrix.clear()
            if self.pair_dialog:
                self.pair_code_label.set_text('')
                dialog, self.pair_dialog = self.pair_dialog, None
                dialog.destroy()
            if self.pair_button.get_visible() and self.pair_button.get_sensitive():
                self.pair_button.grab_focus()

    return HostWindow()


def validate_platform(metadata, machine, systemd, uid):
    if uid == 0:
        raise HostError('Run Little Game Hub Host as your normal desktop user, not as root. Ubuntu will ask for administrator approval only when needed.')
    if metadata.get('ID') != 'ubuntu' or metadata.get('VERSION_ID') != '24.04':
        raise HostError('This developer test release supports Ubuntu 24.04 LTS only. No host changes were made; do not reinstall or change OS versions automatically.')
    if machine != 'x86_64':
        raise HostError('This release requires an Intel / AMD 64-bit (amd64) computer. ARM and other architectures are unsupported. No host changes were made.')
    if not systemd:
        raise HostError('A real Ubuntu systemd desktop host is required, not a container or a non-systemd session. No host changes were made.')
    return 'Ubuntu 24.04 LTS · amd64 · systemd'


def local_platform():
    import platform
    metadata = {}
    try:
        for line in Path('/etc/os-release').read_text(encoding='utf-8').splitlines():
            key, sep, value = line.partition('=')
            if sep and key in ('ID', 'VERSION_ID'):
                metadata[key] = value.strip().strip('\"').strip("'")
        init = Path('/proc/1/comm').read_text(encoding='utf-8').strip() == 'systemd'
    except OSError as error:
        raise HostError(f'Cannot verify the local Ubuntu platform: {error}') from None
    return validate_platform(metadata, platform.machine(), Path('/run/systemd/system').is_dir() and init, os.geteuid())


def main():
    if len(sys.argv) != 1:
        print('This graphical panel takes no command-line arguments.', file=sys.stderr)
        return 2
    if os.geteuid() == 0:
        print('Run Little Game Hub Host as your normal desktop user, not as root.', file=sys.stderr)
        return 1
    try:
        try:
            local_platform()
        except HostError as error:
            print(str(error), file=sys.stderr)
            import gi
            gi.require_version('Gtk', '3.0')
            from gi.repository import Gtk
            dialog = Gtk.MessageDialog(title='Unsupported host', message_type=Gtk.MessageType.ERROR,
                                       buttons=Gtk.ButtonsType.CLOSE, text='This host is not supported')
            dialog.format_secondary_text(str(error))
            dialog.run()
            dialog.destroy()
            return 1
        window = make_window()
    except (ImportError, ValueError, RuntimeError) as error:
        print(f'Cannot open the GTK3 desktop panel: {error}', file=sys.stderr)
        return 1
    from gi.repository import Gtk
    window.show()
    Gtk.main()
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
