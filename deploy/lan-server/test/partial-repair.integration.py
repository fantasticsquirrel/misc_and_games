#!/usr/bin/python3
"""Disposable Docker proof for the pinned d436 legacy partial-repair path.

This program intentionally uses production installer mode (TEST_MODE=0), the
real incoming repair checker, PostgreSQL 16, TLS, and the fixed production
paths.  It must run as root in a fresh disposable Docker container with the
published old bundle mounted read-only at /legacy-bundle and the corrected
full bundle mounted read-only at /incoming-bundle.

Docker cannot supply the physical NIC or systemd properties required of the
supported host.  The only admissions made here are:

* the one real RFC1918/default-route interface reported by ip is admitted as a
  Docker NIC analogue through a container-local, interface-specific sysfs
  device/driver overlay (it is not claimed to be a physical device); and
* /usr/sbin/systemctl is temporarily supplied by this file.  That adapter
  validates the exact rendered unit bytes, starts their exact ExecStart argv
  as their exact users/groups, derives ActiveState from live processes, and
  stops those processes.  It does not emulate any installer data-plane guard.

No pairing, device, session, or room credential is written to a report or
diagnostic.  The one session token used for before/after authentication and
the optional rollback traffic exists only in process memory.
"""

from __future__ import annotations

import argparse
import grp
import hashlib
import ipaddress
import json
import os
from pathlib import Path
import pwd
import re
import secrets
import shlex
import shutil
import signal
import ssl
import stat
import string
import subprocess
import sys
import time
import urllib.error
import urllib.request


LEGACY_BUNDLE = Path('/legacy-bundle')
INCOMING_BUNDLE = Path('/incoming-bundle')
PG_BIN = Path('/usr/lib/postgresql/16/bin')

APP_ROOT = Path('/opt/little-game-hub')
RELEASES = APP_ROOT / 'releases'
CURRENT = APP_ROOT / 'current'
CONFIG_DIR = Path('/etc/little-game-hub')
CONFIG_FILE = CONFIG_DIR / 'server.json'
TLS_CERT = CONFIG_DIR / 'server.crt'
TLS_KEY = CONFIG_DIR / 'server.key'
HASH_KEY = CONFIG_DIR / 'credential-hash.key'
DATA_ROOT = Path('/var/lib/little-game-hub')
PGDATA = DATA_ROOT / 'postgresql'
STATE_FILE = DATA_ROOT / 'installer-state.json'
SOCKET_DIR = Path('/run/little-game-hub')
APP_RUNTIME_DIR = Path('/run/little-game-hub-app')
BACKUP_ROOT = Path('/var/backups/little-game-hub')
APP_UNIT = Path('/etc/systemd/system/little-game-hub.service')
DB_UNIT = Path('/etc/systemd/system/little-game-hub-db.service')
SYSUSERS = Path('/etc/sysusers.d/little-game-hub.conf')
LAUNCHER = Path('/usr/local/sbin/little-game-hub')

APP_USER = 'little-game-hub'
DB_USER = 'little-game-hub-db'
SERVICE_GROUP = 'little-game-hub'
DB_NAME = 'little_game_hub'
DB_PORT = 55432
LAN_PORT = 8443
OWNER_MARKER = b'little-game-hub-lan-installer-v1\n'

LEGACY_REVISION = 'd436cbf3137cc786ca12f1aa7be68136ba9c7dd1'
LEGACY_RELEASE = '0.1.14-ae087c077ef8d0b8'
LEGACY_MANIFEST_SHA256 = 'f5b93e6316870fecca10a16a44c27c26e32cedb92b023a13bbf59900804b87e3'
LEGACY_LAUNCHER_SHA256 = '653bd7039008987fbe7eafe8208f60f3beb06728cea447589cf13f8d6106b55a'
LEGACY_RELEASE_SHA256 = 'c0fe476cf60bb71fb56bbc54d1853c45a8a3cd634b340957c4e9b40b4444f0e0'
REPAIR_ACK = 'I_ACKNOWLEDGE_REPAIR_ON_ORIGINAL_HOST_PRESERVING_EXISTING_DATA_AND_IDENTITIES'

ADAPTER = Path('/run/lgh-partial-repair-service-adapter')
ADAPTER_CONFIG = ADAPTER / 'config.json'
SYSTEMCTL_ADAPTER = Path('/usr/sbin/systemctl')
SYSTEMD_SENTINEL = Path('/run/systemd/system')

SAFE_ENV = {
    'PATH': '/usr/sbin:/usr/bin:/sbin:/bin',
    'HOME': '/nonexistent',
    'LANG': 'C.UTF-8',
    'LC_ALL': 'C.UTF-8',
}
SECRET_PATTERN = re.compile(
    r'(?:(?:dev|pair|sess)_[A-Za-z0-9_-]{43}|\b[A-HJ-NP-Z2-9]{10}\b)'
)


class ProofError(RuntimeError):
    pass


def redact(value: str) -> str:
    return SECRET_PATTERN.sub('<redacted-credential>', value)


def sha256_bytes(value: bytes) -> str:
    return hashlib.sha256(value).hexdigest()


def sha256_file(path: Path) -> str:
    with path.open('rb') as stream:
        digest = hashlib.sha256()
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(chunk)
        return digest.hexdigest()


def atomic_json(path: Path, value: object, mode: int = 0o600) -> None:
    temporary = path.with_name(path.name + f'.new-{os.getpid()}')
    with temporary.open('x', encoding='utf-8') as stream:
        json.dump(value, stream, sort_keys=True, separators=(',', ':'))
        stream.write('\n')
        stream.flush()
        os.fsync(stream.fileno())
    temporary.chmod(mode)
    os.replace(temporary, path)


def identity_kwargs(user_name: str, group_name: str | None = None) -> dict[str, object]:
    user = pwd.getpwnam(user_name)
    primary = grp.getgrnam(group_name).gr_gid if group_name else user.pw_gid
    groups = sorted(set(os.getgrouplist(user_name, primary) + [primary]))
    return {'user': user.pw_uid, 'group': primary, 'extra_groups': groups}


def run(
    argv: list[str | Path],
    *,
    user: str | None = None,
    group: str | None = None,
    input_text: str | None = None,
    check: bool = True,
    timeout: int = 60,
    sensitive: bool = False,
    binary: bool = False,
) -> subprocess.CompletedProcess:
    kwargs: dict[str, object] = {}
    if user:
        kwargs.update(identity_kwargs(user, group))
    result = subprocess.run(
        [str(item) for item in argv],
        input=input_text.encode() if binary and input_text is not None else input_text,
        capture_output=True,
        text=not binary,
        env=SAFE_ENV,
        timeout=timeout,
        **kwargs,
    )
    if check and result.returncode:
        if sensitive:
            detail = 'diagnostic suppressed because the command handled credentials'
        else:
            stderr = result.stderr.decode('utf-8', 'replace') if binary else result.stderr
            detail = redact((stderr or '').strip()[-1600:]) or 'no stderr'
        raise ProofError(f'{Path(str(argv[0])).name} exited {result.returncode}: {detail}')
    return result


def require(condition: bool, message: str) -> None:
    if not condition:
        raise ProofError(message)


def lstat_record(path: Path, root: Path) -> tuple[object, ...]:
    info = path.lstat()
    relative = '.' if path == root else path.relative_to(root).as_posix()
    common: tuple[object, ...] = (
        relative,
        stat.S_IFMT(info.st_mode),
        stat.S_IMODE(info.st_mode),
        info.st_uid,
        info.st_gid,
        info.st_nlink,
        info.st_size,
        info.st_mtime_ns,
    )
    if stat.S_ISREG(info.st_mode):
        return common + (sha256_file(path),)
    if stat.S_ISLNK(info.st_mode):
        return common + (os.readlink(path),)
    return common


def tree_snapshot(paths: list[Path]) -> tuple[tuple[object, ...], ...]:
    records: list[tuple[object, ...]] = []
    for root in paths:
        if not os.path.lexists(root):
            records.append((str(root), 'absent'))
            continue
        records.append((str(root),) + lstat_record(root, root))
        if root.is_dir() and not root.is_symlink():
            for parent, directories, files in os.walk(root, followlinks=False):
                directories.sort()
                files.sort()
                for name in directories + files:
                    child = Path(parent) / name
                    records.append((str(root),) + lstat_record(child, root))
    return tuple(records)


def identity_snapshot() -> dict[str, tuple[object, ...]]:
    return {
        str(path): (
            sha256_file(path),
            path.stat().st_uid,
            path.stat().st_gid,
            stat.S_IMODE(path.stat().st_mode),
            path.stat().st_mtime_ns,
            path.stat().st_nlink,
        )
        for path in (CONFIG_FILE, TLS_CERT, TLS_KEY, HASH_KEY)
    }


def validate_legacy_tree_profile(root: Path) -> str:
    records: list[tuple[object, ...]] = []
    paths = [root, *sorted(root.rglob('*'), key=lambda item: item.relative_to(root).as_posix())]
    for path in paths:
        info = path.lstat()
        relative = '.' if path == root else path.relative_to(root).as_posix()
        require(info.st_uid == 0 and info.st_gid == 0, 'legacy release tree is not root-owned')
        if stat.S_ISDIR(info.st_mode):
            require(stat.S_IMODE(info.st_mode) == 0o755, 'legacy release directory mode profile differs')
            records.append((relative, 'directory', 0o755, 0, 0))
        elif stat.S_ISREG(info.st_mode):
            expected_mode = 0o755 if relative == 'node/bin/node' else 0o644
            require(stat.S_IMODE(info.st_mode) == expected_mode and info.st_nlink == 1,
                    'legacy release file mode/link profile differs')
            records.append((relative, 'file', expected_mode, 0, 0, info.st_size, sha256_file(path)))
        else:
            raise ProofError('legacy release tree contains a link or special entry')
    require(sum(1 for record in records if record[1] == 'file') == 268,
            'legacy release tree does not contain 266 manifest files plus its two ownership files')
    return sha256_bytes(json.dumps(records, separators=(',', ':')).encode())


def bundle_manifest(bundle: Path) -> None:
    manifest = bundle / 'MANIFEST.sha256'
    require(manifest.is_file() and not manifest.is_symlink(), f'{bundle} has no regular bundle manifest')
    expected: dict[str, str] = {}
    for line in manifest.read_text('utf-8').splitlines():
        match = re.fullmatch(r'([0-9a-f]{64})  (Install|Host|payload/[A-Za-z0-9@._/+:-]+)', line)
        require(match is not None, f'{bundle} has an unsafe manifest record')
        digest, relative = match.groups()
        require(relative not in expected, f'{bundle} repeats a manifest path')
        expected[relative] = digest
    actual = sorted(
        path.relative_to(bundle).as_posix()
        for base in (bundle / 'Install', bundle / 'Host', bundle / 'payload')
        for path in ([base] if base.is_file() else base.rglob('*'))
        if path.is_file()
    )
    require(sorted(expected) == actual, f'{bundle} manifest does not enumerate its exact files')
    for relative, digest in expected.items():
        path = bundle / relative
        require(not path.is_symlink() and path.stat().st_nlink == 1, f'{bundle} contains a linked file')
        require(sha256_file(path) == digest, f'{bundle} checksum mismatch for {relative}')


def assert_read_only_mount(path: Path) -> None:
    result = run(['findmnt', '-n', '-o', 'OPTIONS', '--target', path])
    options = set(result.stdout.strip().split(','))
    require('ro' in options, f'{path} must be supplied by a read-only mount')


def preflight() -> bool:
    require(os.geteuid() == 0, 'root is required')
    require(Path('/.dockerenv').is_file(), 'this proof is restricted to a disposable Docker container')
    require(os.uname().machine == 'x86_64', 'the pinned bundles require x86_64')
    os_release = Path('/etc/os-release').read_text('utf-8')
    require(re.search(r'^ID=ubuntu$', os_release, re.MULTILINE) is not None, 'Ubuntu is required')
    require(re.search(r'^VERSION_ID="?24\.04"?$', os_release, re.MULTILINE) is not None, 'Ubuntu 24.04 is required')
    for tool in ('curl', 'findmnt', 'ip', 'jq', 'openssl', 'runuser', 'systemd-sysusers',
                 'tar', 'timeout'):
        require(shutil.which(tool) is not None, f'missing preinstalled tool: {tool}')
    for binary in ('createdb', 'initdb', 'pg_controldata', 'pg_ctl', 'pg_dump', 'postgres', 'psql'):
        require((PG_BIN / binary).is_file(), f'missing preinstalled PostgreSQL 16 tool: {binary}')
    require(run([PG_BIN / 'postgres', '--version']).stdout.startswith('postgres (PostgreSQL) 16.'),
            'this proof requires PostgreSQL 16')
    assert_read_only_mount(LEGACY_BUNDLE)
    assert_read_only_mount(INCOMING_BUNDLE)
    bundle_manifest(LEGACY_BUNDLE)
    bundle_manifest(INCOMING_BUNDLE)
    require(sha256_file(LEGACY_BUNDLE / 'Install') == LEGACY_LAUNCHER_SHA256,
            'legacy bundle Install is not the pinned published launcher')
    require(sha256_file(LEGACY_BUNDLE / 'payload/release.json') == LEGACY_RELEASE_SHA256,
            'legacy bundle release.json is not pinned')
    legacy_release = json.loads((LEGACY_BUNDLE / 'payload/release.json').read_text('utf-8'))
    require(legacy_release.get('releaseId') == LEGACY_RELEASE, 'legacy bundle release ID differs')
    require(legacy_release.get('sourceRevision') == LEGACY_REVISION, 'legacy bundle source revision differs')
    incoming_release = json.loads((INCOMING_BUNDLE / 'payload/release.json').read_text('utf-8'))
    require(incoming_release.get('releaseId') != LEGACY_RELEASE, 'incoming bundle is not a corrected release')
    require((INCOMING_BUNDLE / 'payload/runtime/server/dist/src/repair-check-cli.js').is_file(),
            'incoming bundle has no compiled repair checker')
    for path in (APP_ROOT, CONFIG_DIR, DATA_ROOT, BACKUP_ROOT, APP_UNIT, DB_UNIT, SYSUSERS, LAUNCHER, APP_RUNTIME_DIR):
        require(not os.path.lexists(path), f'fresh container required; production path already exists: {path}')
    for name in (APP_USER, DB_USER):
        try:
            pwd.getpwnam(name)
        except KeyError:
            pass
        else:
            raise ProofError(f'fresh container required; dedicated account exists: {name}')
    machine_id = Path('/etc/machine-id')
    initialized = False
    current = ''
    if machine_id.exists() and not machine_id.is_symlink():
        current = machine_id.read_text('ascii').strip()
    if not re.fullmatch(r'[0-9a-f]{32}', current) or current == '0' * 32:
        require(not machine_id.is_symlink(), 'refusing a linked machine-id')
        machine_id.write_text(secrets.token_hex(16) + '\n', encoding='ascii')
        machine_id.chmod(0o444)
        os.chown(machine_id, 0, 0)
        initialized = True
    require(machine_id.stat().st_uid == 0 and machine_id.stat().st_nlink == 1,
            'machine-id must be one root-owned regular file')
    return initialized


def select_docker_network() -> tuple[str, str, str, str]:
    addresses = json.loads(run(['ip', '-j', '-4', 'address', 'show', 'up', 'scope', 'global']).stdout)
    routes = json.loads(run(['ip', '-j', '-4', 'route', 'show', 'default']).stdout)
    private = tuple(ipaddress.ip_network(value) for value in ('10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16'))
    candidates: list[tuple[str, ipaddress.IPv4Address, int]] = []
    forbidden = re.compile(r'^(lo|docker\d*|br-|veth|virbr|tun|tap|wg|tailscale|zt|cni|flannel|cali|podman|vmnet|vboxnet|lxc|lxd|macvlan|ipvlan|dummy|bond)')
    for link in addresses:
        name = link.get('ifname')
        for record in link.get('addr_info', []):
            if record.get('family') != 'inet' or record.get('scope') != 'global':
                continue
            address = ipaddress.ip_address(record['local'])
            require(isinstance(address, ipaddress.IPv4Address), 'non-IPv4 Docker candidate')
            require(any(address in block for block in private), 'Docker proof refuses a public address')
            if isinstance(name, str) and not forbidden.match(name):
                candidates.append((name, address, int(record['prefixlen'])))
    require(len(candidates) == 1, 'Docker proof requires exactly one installer-admissible private NIC analogue')
    require(len(routes) == 1, 'Docker proof requires exactly one IPv4 default route')
    name, address, prefix = candidates[0]
    route = routes[0]
    require(route.get('dev') == name and isinstance(route.get('gateway'), str),
            'Docker default route does not match the admitted NIC')
    network = ipaddress.ip_network(f'{address}/{prefix}', strict=False)
    gateway = ipaddress.ip_address(route['gateway'])
    require(gateway in network and gateway not in (network.network_address, network.broadcast_address),
            'Docker gateway is outside the admitted subnet')
    return name, str(address), str(network), str(gateway)


def install_nic_admission(interface_name: str) -> Path | None:
    """Require a parent-supplied read-only NIC evidence mount; no privileged mount."""
    require(re.fullmatch(r'[A-Za-z0-9_.:-]{1,15}', interface_name) is not None,
            'selected Docker interface name is unsafe')
    assert_read_only_mount(Path('/sys/class/net'))
    class_entry = Path('/sys/class/net') / interface_name
    device = class_entry / 'device'
    driver = device / 'driver'
    require(class_entry.is_dir() and not class_entry.is_symlink() and device.is_dir() and driver.is_dir(),
            'parent must provide the explicit read-only Docker NIC evidence overlay')
    require('/virtual/' not in str(device.resolve()), 'admitted Docker NIC path is still virtual')
    ADAPTER.mkdir(mode=0o700, exist_ok=True)
    return None


def extract_old_template(variable: str, mapping: dict[str, str]) -> bytes:
    source = (LEGACY_BUNDLE / 'Install').read_text('utf-8')
    marker = f'cat >"${variable}" <<EOF\n'
    require(source.count(marker) == 1, f'legacy installer has no unique {variable} template')
    template = source.split(marker, 1)[1].split('\nEOF', 1)[0] + '\n'
    return string.Template(template).substitute(mapping).encode('utf-8')


def write_owned(path: Path, content: bytes, mode: int, uid: int = 0, gid: int = 0) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open('xb') as stream:
        stream.write(content)
    path.chmod(mode)
    os.chown(path, uid, gid)


def create_accounts_and_layout(
    network: tuple[str, str, str, str],
) -> tuple[pwd.struct_passwd, pwd.struct_passwd, int, str]:
    mapping = {
        'OWNER_MARKER': OWNER_MARKER.decode().strip(),
        'APP_USER': APP_USER,
        'DB_USER': DB_USER,
        'SERVICE_GROUP': SERVICE_GROUP,
        'DATA_ROOT': str(DATA_ROOT),
        'PGDATA': str(PGDATA),
        'PG_BIN': str(PG_BIN),
        'DB_PORT': str(DB_PORT),
        'SOCKET_DIR': str(SOCKET_DIR),
        'CURRENT_LINK': str(CURRENT),
        'CONFIG_FILE': str(CONFIG_FILE),
        'NODE_BIN': str(CURRENT / 'node/bin/node'),
    }
    write_owned(SYSUSERS, extract_old_template('SYSUSERS_FILE', mapping), 0o644)
    run(['systemd-sysusers', SYSUSERS])
    app = pwd.getpwnam(APP_USER)
    database = pwd.getpwnam(DB_USER)
    service_gid = grp.getgrnam(SERVICE_GROUP).gr_gid
    require(app.pw_uid > 0 and database.pw_uid > 0 and app.pw_uid != database.pw_uid,
            'dedicated account IDs are invalid')
    require(app.pw_dir == '/nonexistent' and app.pw_shell == '/usr/sbin/nologin',
            'application account profile differs')
    require(database.pw_dir == str(DATA_ROOT) and database.pw_shell == '/usr/sbin/nologin',
            'database account profile differs')
    require(service_gid in os.getgrouplist(APP_USER, app.pw_gid),
            'application account lacks the service group')
    require(service_gid in os.getgrouplist(DB_USER, database.pw_gid),
            'database account lacks the service group')

    for path, mode, uid, gid in (
        (APP_ROOT, 0o755, 0, 0),
        (RELEASES, 0o755, 0, 0),
        (CONFIG_DIR, 0o710, 0, service_gid),
        (DATA_ROOT, 0o710, 0, service_gid),
        (BACKUP_ROOT, 0o710, 0, service_gid),
        (BACKUP_ROOT / 'logical', 0o700, app.pw_uid, service_gid),
    ):
        path.mkdir(parents=True, exist_ok=True)
        path.chmod(mode)
        os.chown(path, uid, gid)
    write_owned(APP_ROOT / '.installer-owner', OWNER_MARKER, 0o644)
    for directory in (CONFIG_DIR, DATA_ROOT, BACKUP_ROOT):
        write_owned(directory / '.installer-owner', OWNER_MARKER, 0o600)

    old = RELEASES / LEGACY_RELEASE
    old.mkdir()
    shutil.copytree(LEGACY_BUNDLE / 'payload/runtime', old, dirs_exist_ok=True, copy_function=shutil.copy2)
    shutil.copytree(LEGACY_BUNDLE / 'payload/docs', old / 'docs', copy_function=shutil.copy2)
    shutil.copy2(LEGACY_BUNDLE / 'payload/release.json', old / 'release.json')
    write_owned(old / '.installer-owner', OWNER_MARKER, 0o644)
    records: list[str] = []
    for path in sorted(old.rglob('*'), key=lambda item: item.relative_to(old).as_posix()):
        if not path.is_file() or path.name in ('.installer-owner', '.release-manifest.sha256'):
            continue
        records.append(f'{sha256_file(path)}  {path.relative_to(old).as_posix()}\n')
    write_owned(old / '.release-manifest.sha256', ''.join(records).encode(), 0o644)
    require(len(records) == 266, 'legacy installed manifest does not contain the pinned 266 records')
    require(sha256_file(old / '.release-manifest.sha256') == LEGACY_MANIFEST_SHA256,
            'legacy installed manifest is not independently pinned')
    for path in old.rglob('*'):
        require(not path.is_symlink(), 'legacy payload unexpectedly contains a symlink')
        os.chown(path, 0, 0)
        path.chmod(0o755 if path.is_dir() else 0o644)
    (old / 'node/bin/node').chmod(0o755)
    old.chmod(0o755)
    os.chown(old, 0, 0)
    legacy_profile = validate_legacy_tree_profile(old)
    CURRENT.symlink_to(f'releases/{LEGACY_RELEASE}', target_is_directory=True)

    shutil.copyfile(LEGACY_BUNDLE / 'Install', LAUNCHER)
    LAUNCHER.chmod(0o755)
    os.chown(LAUNCHER, 0, 0)
    require(sha256_file(LAUNCHER) == LEGACY_LAUNCHER_SHA256, 'installed old launcher is not pinned')

    write_owned(APP_UNIT, extract_old_template('APP_UNIT', mapping), 0o644)
    write_owned(DB_UNIT, extract_old_template('DB_UNIT', mapping), 0o644)

    name, address, subnet, _gateway = network
    run([
        'openssl', 'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1',
        '-sha256', '-nodes', '-days', '3650', '-subj', '/CN=Little Game Hub LAN',
        '-addext', f'subjectAltName=IP:{address}', '-keyout', TLS_KEY, '-out', TLS_CERT,
    ])
    HASH_KEY.write_bytes(os.urandom(32))
    config = {
        'schemaVersion': 1,
        'mode': 'production-lan',
        'serverName': 'Preserved Docker family',
        'network': {
            'interfaceName': name,
            'bindAddress': address,
            'allowedSubnet': subnet,
            'port': LAN_PORT,
            'allowedOrigin': f'https://{address}:{LAN_PORT}',
        },
        'tls': {'certificateFile': str(TLS_CERT), 'privateKeyFile': str(TLS_KEY)},
        'secrets': {'credentialHashKeyFile': str(HASH_KEY)},
        'database': {
            'socketDirectory': str(SOCKET_DIR),
            'port': DB_PORT,
            'database': DB_NAME,
            'user': APP_USER,
            'maxConnections': 12,
            'connectTimeoutMs': 2000,
            'queryTimeoutMs': 2000,
        },
    }
    CONFIG_FILE.write_text(json.dumps(config, separators=(',', ':')) + '\n', encoding='utf-8')
    for path in (TLS_CERT, TLS_KEY, HASH_KEY, CONFIG_FILE):
        path.chmod(0o600)
        os.chown(path, app.pw_uid, service_gid)

    retained = BACKUP_ROOT / 'preexisting-backup'
    retained.mkdir(mode=0o700)
    os.chown(retained, 0, 0)
    write_owned(retained / 'receipt.txt', b'preexisting backup retained\n', 0o600)
    return app, database, service_gid, legacy_profile


def proc_record(pid: int) -> tuple[str, str] | None:
    try:
        fields = Path(f'/proc/{pid}/stat').read_text('ascii').split()
        return fields[2], fields[21]
    except (FileNotFoundError, ProcessLookupError, PermissionError, IndexError):
        return None


def adapter_load() -> dict[str, object]:
    require(os.geteuid() == 0 and Path('/.dockerenv').is_file(), 'service adapter is Docker-root only')
    info = ADAPTER_CONFIG.stat()
    require(info.st_uid == 0 and stat.S_IMODE(info.st_mode) == 0o600 and info.st_nlink == 1,
            'unsafe service adapter configuration')
    return json.loads(ADAPTER_CONFIG.read_text('utf-8'))


def parsed_service_properties(path: Path) -> dict[str, str]:
    section = ''
    properties: dict[str, str] = {}
    for raw in path.read_text('utf-8').splitlines():
        line = raw.strip()
        if not line or line.startswith(('#', ';')):
            continue
        if line.startswith('[') and line.endswith(']'):
            section = line[1:-1]
            continue
        if section != 'Service':
            continue
        require('=' in line, 'service adapter found a malformed unit directive')
        key, value = line.split('=', 1)
        require(key not in properties, 'service adapter refuses repeated service directives')
        properties[key] = value
    return properties


def application_unit_templates(legacy: bytes) -> dict[str, dict[str, str | None]]:
    """Fixture-only exact byte variants; never accept arbitrary edited units.

    Initial bytes are extracted from the independently pinned legacy bundle.
    Keep their hash, the shipped NETLINK-only variant and the Devices variant.
    """
    families = b'RestrictAddressFamilies=AF_UNIX AF_INET\n'
    require(legacy.count(families) == 1 and legacy.count(b'UMask=0077\n') == 1
            and legacy.count(b'ProtectSystem=strict\n') == 1
            and b'RuntimeDirectory=' not in legacy and b'ReadWritePaths=' not in legacy,
            'initial application unit is not the historical runtime-free template')
    netlink = legacy.replace(families, b'RestrictAddressFamilies=AF_UNIX AF_INET AF_NETLINK\n')
    devices = netlink.replace(b'UMask=0077\n',
        b'UMask=0077\nRuntimeDirectory=little-game-hub-app\nRuntimeDirectoryMode=0700\n')
    devices = devices.replace(b'ProtectSystem=strict\n',
        b'ProtectSystem=strict\nReadWritePaths=/run/little-game-hub-app\n')
    return {
        hashlib.sha256(legacy).hexdigest(): {'runtimeDirectory': None, 'runtimeDirectoryMode': None},
        hashlib.sha256(netlink).hexdigest(): {'runtimeDirectory': None, 'runtimeDirectoryMode': None},
        hashlib.sha256(devices).hexdigest(): {'runtimeDirectory': str(APP_RUNTIME_DIR), 'runtimeDirectoryMode': '0700'},
    }


def adapter_unit(config: dict[str, object], unit_name: str) -> dict[str, object]:
    units = config.get('units')
    require(isinstance(units, dict) and unit_name in units, 'service adapter received an unowned unit')
    unit = units[unit_name]
    require(isinstance(unit, dict), 'invalid service adapter unit')
    path = Path(str(unit['path']))
    require(path.is_file() and not path.is_symlink() and path.stat().st_uid == 0,
            'service adapter unit file is unsafe')
    actual_hash = sha256_file(path)
    if unit_name == 'little-game-hub.service':
        templates = unit.get('allowedTemplates')
        require(isinstance(templates, dict) and actual_hash in templates,
                'service adapter application unit is not an exact reviewed template')
        template = templates[actual_hash]
        require(isinstance(template, dict) and set(template) == {'runtimeDirectory', 'runtimeDirectoryMode'},
                'invalid application unit template metadata')
        unit = {**unit, **template}
    else:
        require(actual_hash == unit['sha256'], 'service adapter unit bytes changed')
    properties = parsed_service_properties(path)
    command = unit.get('command')
    require(isinstance(command, list) and all(isinstance(item, str) for item in command),
            'invalid adapter ExecStart')
    require(shlex.split(properties.get('ExecStart', '')) == command,
            'service adapter command does not equal the rendered ExecStart')
    require(properties.get('User') == unit.get('user') and properties.get('Group') == unit.get('group'),
            'service adapter identity does not equal the rendered unit')
    environment = unit.get('environment')
    require(isinstance(environment, dict), 'invalid adapter environment')
    rendered_environment = properties.get('Environment')
    expected_environment = ' '.join(f'{key}={value}' for key, value in environment.items())
    require((rendered_environment or '') == expected_environment,
            'service adapter environment does not equal the rendered unit')
    working = unit.get('workingDirectory') or '/'
    require(properties.get('WorkingDirectory', '/') == working,
            'service adapter working directory does not equal the rendered unit')
    runtime = unit.get('runtimeDirectory')
    expected_runtime = str(Path('/run') / properties['RuntimeDirectory']) if 'RuntimeDirectory' in properties else None
    require(runtime == expected_runtime, 'service adapter runtime directory does not equal the rendered unit')
    if runtime is not None:
        require(properties.get('RuntimeDirectoryMode') == unit.get('runtimeDirectoryMode'),
                'service adapter runtime directory mode differs from the rendered unit')
    require(properties.get('Type') in ('simple', 'notify'), 'service adapter received an unsupported unit type')
    return unit


def adapter_pid_file(unit_name: str) -> Path:
    return ADAPTER / f'{unit_name}.process.json'


def adapter_live(unit_name: str) -> tuple[bool, dict[str, object] | None]:
    path = adapter_pid_file(unit_name)
    if not path.is_file():
        return False, None
    try:
        record = json.loads(path.read_text('utf-8'))
        pid = int(record['pid'])
        observed = proc_record(pid)
        if observed is None or observed[0] == 'Z' or observed[1] != str(record['starttime']):
            return False, record
        return True, record
    except (ValueError, KeyError, json.JSONDecodeError):
        raise ProofError('invalid service adapter process record')


def adapter_audit(action: str, unit_name: str) -> None:
    with (ADAPTER / 'actions.log').open('a', encoding='utf-8') as stream:
        stream.write(f'{action} {unit_name}\n')


def adapter_start(unit_name: str, unit: dict[str, object]) -> int:
    live, _record = adapter_live(unit_name)
    if live:
        return 0
    runtime = unit.get('runtimeDirectory')
    if runtime:
        directory = Path(str(runtime))
        expected_directory = APP_RUNTIME_DIR if unit_name == 'little-game-hub.service' else SOCKET_DIR
        expected_mode = 0o700 if unit_name == 'little-game-hub.service' else 0o770
        require(directory == expected_directory and not os.path.lexists(directory),
                'service runtime directory was not cleanly absent before start')
        require(unit.get('runtimeDirectoryMode') == f'{expected_mode:04o}', 'unexpected service runtime mode')
        directory.mkdir(mode=expected_mode)
        directory.chmod(expected_mode)
        os.chown(directory, pwd.getpwnam(str(unit['user'])).pw_uid, grp.getgrnam(str(unit['group'])).gr_gid)
    log_path = ADAPTER / f'{unit_name}.log'
    log = log_path.open('ab', buffering=0)
    environment = dict(SAFE_ENV)
    environment.update(unit.get('environment', {}))
    command = unit.get('command')
    require(isinstance(command, list) and all(isinstance(item, str) for item in command),
            'invalid adapter ExecStart')
    try:
        process = subprocess.Popen(
            command,
            cwd=str(unit.get('workingDirectory') or '/'),
            env=environment,
            stdin=subprocess.DEVNULL,
            stdout=log,
            stderr=subprocess.STDOUT,
            start_new_session=True,
            **identity_kwargs(str(unit['user']), str(unit['group'])),
        )
    finally:
        log.close()
    deadline = time.monotonic() + 2
    observed = None
    while time.monotonic() < deadline:
        observed = proc_record(process.pid)
        if observed is not None:
            break
        time.sleep(0.01)
    require(observed is not None, 'service adapter could not observe the started process')
    atomic_json(adapter_pid_file(unit_name), {'pid': process.pid, 'starttime': observed[1]})
    adapter_audit('start', unit_name)
    return 0


def adapter_stop(unit_name: str, unit: dict[str, object]) -> int:
    live, record = adapter_live(unit_name)
    if live and record is not None:
        pid = int(record['pid'])
        try:
            os.kill(pid, signal.SIGTERM)
        except ProcessLookupError:
            pass
        deadline = time.monotonic() + 65
        while time.monotonic() < deadline:
            current = proc_record(pid)
            if current is None or current[0] == 'Z' or current[1] != str(record['starttime']):
                break
            time.sleep(0.1)
        else:
            try:
                os.killpg(pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            deadline = time.monotonic() + 5
            while time.monotonic() < deadline and proc_record(pid) not in (None, ('Z', str(record['starttime']))):
                time.sleep(0.05)
        current = proc_record(pid)
        require(current is None or current[0] == 'Z' or current[1] != str(record['starttime']),
                'service adapter could not stop the live process')
    adapter_pid_file(unit_name).unlink(missing_ok=True)
    runtime = unit.get('runtimeDirectory')
    if runtime is not None and os.path.lexists(str(runtime)):
        directory = Path(str(runtime))
        expected_directory = APP_RUNTIME_DIR if unit_name == 'little-game-hub.service' else SOCKET_DIR
        expected_mode = 0o700 if unit_name == 'little-game-hub.service' else 0o770
        require(directory == expected_directory and directory.is_dir() and not directory.is_symlink(),
                'unsafe socket runtime path after stop')
        info = directory.stat()
        require(info.st_uid == pwd.getpwnam(str(unit['user'])).pw_uid
                and stat.S_IMODE(info.st_mode) == expected_mode, 'unsafe socket runtime ownership/mode after stop')
        shutil.rmtree(directory)
    adapter_audit('stop', unit_name)
    return 0


def adapter_failure_gate(config: dict[str, object], unit_name: str) -> bool:
    if config.get('failureMode') != 'rollback-after-state' or unit_name != 'little-game-hub-db.service':
        return False
    if not STATE_FILE.is_file() or (ADAPTER / 'post-state-failure.injected').exists():
        return False
    (ADAPTER / 'post-state-gate.waiting').touch(mode=0o600)
    deadline = time.monotonic() + 40
    while time.monotonic() < deadline and not (ADAPTER / 'post-state-gate.resume').exists():
        time.sleep(0.05)
    require((ADAPTER / 'post-state-gate.resume').exists(), 'post-state traffic gate timed out')
    (ADAPTER / 'post-state-failure.injected').touch(mode=0o600)
    return True


def systemctl_main(arguments: list[str]) -> int:
    try:
        config = adapter_load()
        require(arguments, 'service adapter needs an action')
        action = arguments[0]
        if action in ('daemon-reload',):
            adapter_audit(action, '-')
            return 0
        require(arguments[-1] in ('little-game-hub.service', 'little-game-hub-db.service'),
                'service adapter only admits the two owned units')
        unit_name = arguments[-1]
        unit = adapter_unit(config, unit_name)
        if action == 'show':
            property_arguments = [item for item in arguments[1:-1] if item.startswith('--property=')]
            require(len(property_arguments) == 1 and '--value' in arguments[1:-1],
                    'unsupported service adapter show request')
            property_name = property_arguments[0].split('=', 1)[1]
            if property_name == 'ActiveState':
                print('active' if adapter_live(unit_name)[0] else 'inactive')
            elif property_name == 'FragmentPath':
                print(unit['path'])
            elif property_name == 'DropInPaths':
                print('')
            elif property_name == 'User':
                print(unit['user'])
            elif property_name == 'Group':
                print(unit['group'])
            elif property_name == 'Environment':
                environment = unit.get('environment', {})
                print(' '.join(f'{key}={value}' for key, value in environment.items()))
            elif property_name == 'ExecStart':
                command = unit['command']
                print(f"{{ path={command[0]} ; argv[]={' '.join(command)} ; ignore_errors=no ; "
                      'start_time=[adapter] ; stop_time=[n/a] ; pid=0 ; code=(null) ; status=0/0 }')
            else:
                raise ProofError('unsupported service adapter property')
            return 0
        if action == 'is-active':
            if adapter_failure_gate(config, unit_name):
                print('inactive')
                return 3
            active = adapter_live(unit_name)[0]
            print('active' if active else 'inactive')
            return 0 if active else 3
        if action == 'start':
            return adapter_start(unit_name, unit)
        if action == 'stop':
            return adapter_stop(unit_name, unit)
        if action in ('enable', 'disable'):
            adapter_audit(action, unit_name)
            return 0
        raise ProofError('unsupported service adapter action')
    except Exception as error:  # systemctl-compatible bounded diagnostic
        print(f'Docker service adapter refused: {redact(str(error))}', file=sys.stderr)
        return 1


def install_service_adapter(mode: str, app: pwd.struct_passwd, database: pwd.struct_passwd, service_gid: int) -> bool:
    del app, database, service_gid  # identities are re-resolved in adapter subprocesses
    require(not os.path.lexists(SYSTEMCTL_ADAPTER),
            '/usr/sbin/systemctl already exists; refusing to shadow or replace a container file')
    ADAPTER.mkdir(mode=0o700, exist_ok=True)
    require(ADAPTER.stat().st_uid == 0 and stat.S_IMODE(ADAPTER.stat().st_mode) == 0o700,
            'adapter runtime directory is unsafe')
    created_sentinel = False
    if not SYSTEMD_SENTINEL.exists():
        SYSTEMD_SENTINEL.mkdir(parents=True, mode=0o755)
        created_sentinel = True
    script = Path(__file__).resolve()
    require(script.is_file() and os.access(script, os.X_OK), 'proof file must be executable for the adapter link')
    SYSTEMCTL_ADAPTER.symlink_to(script)
    units = {
        'little-game-hub.service': {
            'path': str(APP_UNIT),
            'sha256': sha256_file(APP_UNIT),
            'allowedTemplates': application_unit_templates(APP_UNIT.read_bytes()),
            'user': APP_USER,
            'group': SERVICE_GROUP,
            'environment': {'NODE_ENV': 'production'},
            'workingDirectory': str(CURRENT),
            'runtimeDirectory': None,
            'runtimeDirectoryMode': None,
            'command': [
                str(CURRENT / 'node/bin/node'), str(CURRENT / 'server/dist/src/cli.js'), 'start',
                '--config', str(CONFIG_FILE), '--acknowledgement', 'I_ACKNOWLEDGE_PRIVATE_LAN_LISTENING',
            ],
        },
        'little-game-hub-db.service': {
            'path': str(DB_UNIT),
            'sha256': sha256_file(DB_UNIT),
            'user': DB_USER,
            'group': SERVICE_GROUP,
            'environment': {},
            'workingDirectory': '/',
            'runtimeDirectory': str(SOCKET_DIR),
            'runtimeDirectoryMode': '0770',
            'command': [
                str(PG_BIN / 'postgres'), '-D', str(PGDATA), '-p', str(DB_PORT), '-k', str(SOCKET_DIR),
                '-c', 'listen_addresses=', '-c', f'unix_socket_group={SERVICE_GROUP}',
                '-c', 'unix_socket_permissions=0770',
            ],
        },
    }
    atomic_json(ADAPTER_CONFIG, {'schemaVersion': 1, 'failureMode': mode, 'units': units})
    return created_sentinel


def create_database(database: pwd.struct_passwd, service_gid: int) -> None:
    PGDATA.mkdir(mode=0o700)
    os.chown(PGDATA, database.pw_uid, service_gid)
    run([
        PG_BIN / 'initdb', '-D', PGDATA, '--no-locale', '--encoding=UTF8', '--auth-local=peer',
        '--auth-host=reject', f'--username={DB_USER}',
    ], user=DB_USER, timeout=90)
    hba = (
        f'local {DB_NAME} {APP_USER} peer\n'
        f'local all {DB_USER} peer\n'
        'local all all reject\n'
        'host all all 0.0.0.0/0 reject\n'
        'host all all ::0/0 reject\n'
    ).encode()
    (PGDATA / 'pg_hba.conf').write_bytes(hba)
    (PGDATA / 'pg_hba.conf').chmod(0o600)
    os.chown(PGDATA / 'pg_hba.conf', database.pw_uid, service_gid)


def service(action: str, unit: str, *, check: bool = True) -> subprocess.CompletedProcess:
    return run([SYSTEMCTL_ADAPTER, action, unit], check=check, timeout=90)


def wait_database() -> None:
    deadline = time.monotonic() + 30
    while time.monotonic() < deadline:
        result = run([
            PG_BIN / 'psql', '-X', '--no-password', f'--host={SOCKET_DIR}', f'--port={DB_PORT}',
            f'--username={DB_USER}', '--dbname=postgres', '-Atqc', 'SELECT 1',
        ], user=DB_USER, check=False, timeout=4)
        if result.returncode == 0 and result.stdout.strip() == '1':
            return
        time.sleep(0.2)
    raise ProofError('real PostgreSQL did not become ready')


def psql(sql: str, *, database: str = DB_NAME, user: str = APP_USER) -> str:
    return run([
        PG_BIN / 'psql', '-X', '--no-password', f'--host={SOCKET_DIR}', f'--port={DB_PORT}',
        f'--username={user}', f'--dbname={database}', '-v', 'ON_ERROR_STOP=1', '-Atqc', sql,
    ], user=user, sensitive=True).stdout.strip()


def provision_database_and_schema() -> None:
    role = psql(f"SELECT 1 FROM pg_roles WHERE rolname='{APP_USER}'", database='postgres', user=DB_USER)
    require(role == '', 'application role unexpectedly exists')
    psql(
        f'CREATE ROLE "{APP_USER}" LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS',
        database='postgres', user=DB_USER,
    )
    run([
        PG_BIN / 'createdb', f'--host={SOCKET_DIR}', f'--port={DB_PORT}', f'--username={DB_USER}',
        f'--owner={APP_USER}', DB_NAME,
    ], user=DB_USER)
    old = RELEASES / LEGACY_RELEASE
    apply_code = """
import {pathToFileURL} from 'node:url';
const base=process.argv[1], config=JSON.parse(process.argv[2]);
const {applySchema}=await import(pathToFileURL(base+'/server/dist/src/schema.js'));
const {createProductionPool}=await import(pathToFileURL(base+'/server/dist/src/database.js'));
const pool=createProductionPool(config);
try { await applySchema(pool); } finally { await pool.end(); }
"""
    database_config = json.loads(CONFIG_FILE.read_text('utf-8'))['database']
    run([
        old / 'node/bin/node', '--input-type=module', '-e', apply_code, str(old),
        json.dumps(database_config, separators=(',', ':')),
    ], user=APP_USER, sensitive=True)
    ledger = psql('SELECT name FROM server_schema_migrations ORDER BY name')
    expected = '\n'.join(json.loads((old / 'schema-migrations.json').read_text('utf-8')))
    require(ledger == expected and len(ledger.splitlines()) == 6, 'real old migration ledger is not complete')


def seed_database() -> dict[str, str]:
    old = RELEASES / LEGACY_RELEASE
    seed_code = r"""
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const base=process.argv[1], config=JSON.parse(process.argv[2]), keyPath=process.argv[3];
const [{createProductionPool},{IdentityService},{createSecretHasher},{LobbyService},{MatchCoordinator},{createProductionRegistry}]=await Promise.all([
  import(pathToFileURL(base+'/server/dist/src/database.js')),
  import(pathToFileURL(base+'/server/dist/src/identity.js')),
  import(pathToFileURL(base+'/server/dist/src/security.js')),
  import(pathToFileURL(base+'/server/dist/src/lobby.js')),
  import(pathToFileURL(base+'/server/dist/src/coordinator.js')),
  import(pathToFileURL(base+'/server/dist/src/modules.js')),
]);
const key=await readFile(keyPath), hasher=createSecretHasher(key); key.fill(0);
const pool=createProductionPool(config), identities=new IdentityService(pool,hasher);
try {
  const issued=await identities.issuePairingCode('Preserved player');
  const paired=await identities.redeemPairingCode(issued.pairingCode,'Preserved device');
  const guestIssue=await identities.issuePairingCode('Preserved guest');
  const guest=await identities.redeemPairingCode(guestIssue.pairingCode,'Preserved guest device');
  const registry=createProductionRegistry(), lobby=new LobbyService(pool,identities,registry,hasher);
  const coordinator=new MatchCoordinator(pool,identities,registry,hasher);
  const created=await lobby.createRoom(paired.sessionToken,'checkers.american.v1',{});
  const roomId=created.room.id;
  await lobby.joinRoom(guest.sessionToken,created.roomCode);
  await lobby.claimSeat(paired.sessionToken,roomId,0);
  await lobby.claimSeat(guest.sessionToken,roomId,1);
  await lobby.setReady(paired.sessionToken,roomId,true);
  await lobby.setReady(guest.sessionToken,roomId,true);
  const {matchId}=await lobby.startMatch(paired.sessionToken,roomId);
  const stored=(await pool.query('SELECT canonical_state FROM matches WHERE id=$1',[matchId])).rows[0];
  const actor=(await pool.query('SELECT actor_id FROM match_seats WHERE match_id=$1 AND player_id=$2',[matchId,paired.playerId])).rows[0].actor_id;
  const module=registry.get('checkers.american.v1'), decoded=module.deserializeState(stored.canonical_state);
  if(!decoded.valid) throw Error('seed game state invalid');
  const hint=module.availableActions(decoded.state,actor)[0];
  if(!hint) throw Error('seed game has no initial action');
  const actionCommand={protocolVersion:3,type:'game.action',matchId,commandId:'preserved_command',expectedRevision:0,action:{type:'move',from:hint.from,to:hint.to}};
  const actionResponse=await coordinator.executeAction(paired.sessionToken,actionCommand);
  if(actionResponse.status!=='accepted') throw Error('seed legal Checkers action refused');
  const botCommand={protocolVersion:3,type:'match.computers.advance',matchId,commandId:'preserved_bot_receipt',expectedRevision:actionResponse.revision};
  const botResponse=await coordinator.advanceComputers(paired.sessionToken,botCommand);
  const authenticated=await identities.validateSession(paired.sessionToken);
  process.stdout.write(JSON.stringify({sessionToken:paired.sessionToken,deviceCredential:paired.deviceCredential,sessionId:authenticated.sessionId,
    playerId:authenticated.playerId,roomId,matchId,actionCommand,actionResponse,botCommand,botResponse}));
} finally { await pool.end(); }
"""
    database_config = json.loads(CONFIG_FILE.read_text('utf-8'))['database']
    result = run([
        old / 'node/bin/node', '--input-type=module', '-e', seed_code, str(old),
        json.dumps(database_config, separators=(',', ':')), HASH_KEY,
    ], user=APP_USER, sensitive=True)
    try:
        seeded = json.loads(result.stdout)
    except json.JSONDecodeError as error:
        raise ProofError('old runtime seed API returned an invalid response') from error
    require(re.fullmatch(r'sess_[A-Za-z0-9_-]{43}', seeded.get('sessionToken', '')) is not None,
            'old runtime did not create a real session token')
    return seeded


def authenticate(runtime: Path, session_token: str) -> dict[str, str]:
    code = r"""
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
let token=''; for await (const chunk of process.stdin) token+=chunk; token=token.trim();
const base=process.argv[1], config=JSON.parse(process.argv[2]), keyPath=process.argv[3];
const [{createProductionPool},{IdentityService},{createSecretHasher}]=await Promise.all([
  import(pathToFileURL(base+'/server/dist/src/database.js')),
  import(pathToFileURL(base+'/server/dist/src/identity.js')),
  import(pathToFileURL(base+'/server/dist/src/security.js')),
]);
const key=await readFile(keyPath), hasher=createSecretHasher(key); key.fill(0);
const pool=createProductionPool(config);
try { const value=await new IdentityService(pool,hasher).validateSession(token);
  process.stdout.write(JSON.stringify({sessionId:value.sessionId,deviceId:value.deviceId,playerId:value.playerId,displayName:value.displayName}));
} finally { token=''; await pool.end(); }
"""
    config = json.loads(CONFIG_FILE.read_text('utf-8'))['database']
    result = run([
        runtime / 'node/bin/node', '--input-type=module', '-e', code, str(runtime),
        json.dumps(config, separators=(',', ':')), HASH_KEY,
    ], user=APP_USER, input_text=session_token + '\n', sensitive=True)
    try:
        value = json.loads(result.stdout)
    except json.JSONDecodeError as error:
        raise ProofError('runtime authentication returned an invalid response') from error
    require(set(value) == {'sessionId', 'deviceId', 'playerId', 'displayName'},
            'runtime authentication response shape differs')
    return value


def database_dump() -> bytes:
    # PG16 security updates randomize plain-dump \restrict/\unrestrict markers.
    # Pin only that fixture marker, retaining an exact unfiltered SQL/row comparison.
    result = run([
        PG_BIN / 'pg_dump', f'--host={SOCKET_DIR}', f'--port={DB_PORT}', f'--username={APP_USER}',
        f'--dbname={DB_NAME}', '--format=plain', '--no-owner', '--no-privileges', '--column-inserts',
        '--restrict-key=LghDisposablePreservationProof',
    ], user=APP_USER, sensitive=True, binary=True, timeout=90)
    return result.stdout


def database_counts() -> dict[str, int]:
    raw = psql("""
SELECT json_build_object(
  'players',(SELECT count(*) FROM players),
  'devices',(SELECT count(*) FROM devices),
  'sessions',(SELECT count(*) FROM sessions),
  'pairingCodes',(SELECT count(*) FROM pairing_codes),
  'rooms',(SELECT count(*) FROM rooms),
  'matches',(SELECT count(*) FROM matches),
  'commandReceipts',(SELECT count(*) FROM command_receipts),
  'botReceipts',(SELECT count(*) FROM bot_advance_receipts),
  'migrations',(SELECT count(*) FROM server_schema_migrations)
)::text
""")
    return {key: int(value) for key, value in json.loads(raw).items()}


def prove_old_symlink_exit() -> None:
    old_node = CURRENT / 'node/bin/node'
    command = [
        str(old_node), str(CURRENT / 'server/dist/src/cli.js'), 'start', '--config', str(CONFIG_FILE),
        '--acknowledgement', 'I_ACKNOWLEDGE_PRIVATE_LAN_LISTENING',
    ]
    process = subprocess.Popen(
        command,
        env=SAFE_ENV,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        start_new_session=True,
        **identity_kwargs(APP_USER, SERVICE_GROUP),
    )
    try:
        try:
            status = process.wait(timeout=10)
        except subprocess.TimeoutExpired as error:
            process.terminate()
            process.wait(timeout=10)
            raise ProofError('old symlinked CLI stayed running; expected the pinned exit-0 predecessor defect') from error
        require(status == 0, 'old symlinked CLI did not reproduce its exit-0 predecessor defect')
        require(not https_ready(wait_seconds=1), 'old exit-0 CLI unexpectedly exposed ready HTTPS')
    finally:
        if process.poll() is None:
            process.kill()
            process.wait(timeout=5)


def https_opener() -> urllib.request.OpenerDirector:
    context = ssl.create_default_context(cafile=str(TLS_CERT))
    return urllib.request.build_opener(urllib.request.ProxyHandler({}), urllib.request.HTTPSHandler(context=context))


def https_ready(*, wait_seconds: int = 25) -> bool:
    address = json.loads(CONFIG_FILE.read_text('utf-8'))['network']['bindAddress']
    opener = https_opener()
    deadline = time.monotonic() + wait_seconds
    while time.monotonic() < deadline:
        try:
            with opener.open(f'https://{address}:{LAN_PORT}/readyz', timeout=1) as response:
                value = json.load(response)
            if response.status == 200 and value == {'status': 'ready'}:
                return True
        except (OSError, urllib.error.URLError, ValueError):
            pass
        time.sleep(0.2)
    return False


def create_real_traffic(device_credential: str) -> str:
    """Commit a real HTTPS resume using a preserved credential, without room conflicts."""
    config = json.loads(CONFIG_FILE.read_text('utf-8'))
    address = config['network']['bindAddress']
    body = json.dumps({'deviceCredential': device_credential}, separators=(',', ':')).encode()
    request = urllib.request.Request(
        f'https://{address}:{LAN_PORT}/v1/sessions/resume', data=body, method='POST',
        headers={'Content-Type': 'application/json', 'Origin': config['network']['allowedOrigin']},
    )
    try:
        with https_opener().open(request, timeout=8) as response:
            payload = response.read()
            status = response.status
        require(status == 201, 'post-state HTTPS write did not return 201')
        parsed = json.loads(payload)
        session_id = parsed.get('sessionId')
        require(isinstance(session_id, str) and re.fullmatch(r'[0-9a-f-]{36}', session_id) is not None,
                'post-state HTTPS resume omitted its session identity')
        return session_id
    except urllib.error.HTTPError as error:
        raise ProofError(f'post-state HTTPS write was refused with status {error.code}') from None
    except urllib.error.URLError as error:
        raise ProofError('post-state HTTPS write could not reach the live repaired service') from error


def preview_and_assert_read_only(network: tuple[str, str, str, str]) -> dict[str, object]:
    watched = [APP_ROOT, CONFIG_DIR, DATA_ROOT, BACKUP_ROOT, APP_UNIT, DB_UNIT, SYSUSERS, LAUNCHER]
    before = tree_snapshot(watched)
    result = run([INCOMING_BUNDLE / 'Install', 'preview'], timeout=120)
    try:
        preview = json.loads(result.stdout)
    except json.JSONDecodeError as error:
        raise ProofError('incoming production preview did not return one JSON object') from error
    require(tree_snapshot(watched) == before, 'repair preview wrote to the owned production layout')
    expected_top = {
        'operation', 'releaseId', 'installedReleaseId', 'bindAddress', 'interfaceName', 'allowedSubnet',
        'gateway', 'port', 'serverName', 'missingPrerequisites', 'repair',
    }
    require(set(preview) == expected_top, 'repair preview wire keys differ')
    require(preview['operation'] == 'repair' and preview['installedReleaseId'] == LEGACY_RELEASE,
            'repair preview did not identify the exact predecessor')
    require(preview['releaseId'] == json.loads((INCOMING_BUNDLE / 'payload/release.json').read_text())['releaseId'],
            'repair preview did not select the incoming release')
    name, address, subnet, gateway = network
    require((preview['interfaceName'], preview['bindAddress'], preview['allowedSubnet'], preview['gateway']) ==
            (name, address, subnet, gateway), 'repair preview differs from the independently admitted Docker NIC')
    require(preview['port'] == LAN_PORT and preview['missingPrerequisites'] == [],
            'repair preview port/prerequisite contract differs')
    repair = preview['repair']
    require(isinstance(repair, dict) and set(repair) == {
        'sourceRevision', 'hostFingerprint', 'inputFingerprint', 'certificatePin',
        'applicationService', 'databaseService',
    }, 'repair nested wire keys differ')
    machine_id = Path('/etc/machine-id').read_text('ascii').strip()
    require(repair['sourceRevision'] == LEGACY_REVISION, 'repair source pin differs')
    require(repair['hostFingerprint'] == sha256_bytes(machine_id.encode()), 'repair host fingerprint differs')
    require(re.fullmatch(r'[0-9a-f]{64}', str(repair['inputFingerprint'])) is not None,
            'repair input fingerprint is malformed')
    require(re.fullmatch(r'sha256/[A-Za-z0-9+/]{43}=', str(repair['certificatePin'])) is not None,
            'repair certificate pin is malformed')
    require(repair['applicationService'] == repair['databaseService'] == 'inactive',
            'repair preview did not observe both real processes stopped')
    return preview


def repair_argv(preview: dict[str, object]) -> list[str]:
    return [
        str(INCOMING_BUNDLE / 'Install'), 'repair', '--yes', '--reviewed-context',
        json.dumps(preview, sort_keys=True, separators=(',', ':')),
        '--repair-acknowledgement', REPAIR_ACK,
    ]


def validate_live_process(unit_name: str, user_name: str, group_name: str, executable: str) -> None:
    live, record = adapter_live(unit_name)
    require(live and record is not None, f'{unit_name} is not a live adapter-observed process')
    pid = int(record['pid'])
    status: dict[str, str] = {}
    for line in Path(f'/proc/{pid}/status').read_text('ascii').splitlines():
        if ':' in line:
            key, value = line.split(':', 1)
            status[key] = value.strip()
    require(int(status['Uid'].split()[0]) == pwd.getpwnam(user_name).pw_uid,
            f'{unit_name} has the wrong real UID')
    require(int(status['Gid'].split()[0]) == grp.getgrnam(group_name).gr_gid,
            f'{unit_name} has the wrong real primary GID')
    # Docker root intentionally lacks CAP_SYS_PTRACE. Inspect executable bytes
    # as the observed process owner instead of granting the container that cap.
    observed_executable = run(['readlink', '-f', f'/proc/{pid}/exe'], user=user_name, group=group_name).stdout.strip()
    require(observed_executable == os.path.realpath(executable),
            f'{unit_name} runs the wrong executable')


def validate_snapshot_and_journal(expected_phase: str) -> tuple[Path, dict[str, object]]:
    repairs = sorted(BACKUP_ROOT.glob('repair-*'))
    require(len(repairs) == 1, 'repair did not retain exactly one recovery directory')
    recovery = repairs[0]
    journal_path = recovery / 'journal.json'
    snapshot = recovery / 'snapshot'
    archive = snapshot / 'recovery.tar'
    journal = json.loads(journal_path.read_text('utf-8'))
    require(journal.get('phase') == expected_phase, 'repair journal phase differs')
    require(journal.get('originalState') == 'absent', 'repair journal did not bind original state absence')
    require(journal.get('binding') == 'operator-confirmed-original-host-new-management-binding',
            'repair journal omitted the honest binding qualification')
    require(sha256_file(archive) == journal.get('snapshotSha256'), 'recovery snapshot hash differs from journal')
    for path, mode in ((recovery, 0o700), (journal_path, 0o600), (snapshot, 0o500), (archive, 0o400)):
        info = path.stat()
        require(info.st_uid == 0 and stat.S_IMODE(info.st_mode) == mode,
                f'recovery material is not root-private: {path}')
    listing = run(['tar', '--list', f'--file={archive}']).stdout.splitlines()
    required = {
        str(PGDATA).lstrip('/') + '/',
        str(CONFIG_DIR).lstrip('/') + '/',
        str(APP_UNIT).lstrip('/'),
        str(DB_UNIT).lstrip('/'),
        str(SYSUSERS).lstrip('/'),
        str(LAUNCHER).lstrip('/'),
        str(CURRENT).lstrip('/'),
    }
    require(required.issubset(set(listing)), 'recovery archive omits a required predecessor path')
    return recovery, journal


def prove_success(
    preview: dict[str, object],
    identity_before: dict[str, tuple[object, ...]],
    dump_before: bytes,
    auth_before: dict[str, str],
    seeded: dict[str, str],
    retained_before: tuple[tuple[object, ...], ...],
) -> dict[str, object]:
    result = run(repair_argv(preview), timeout=240)
    require('Repair complete:' in result.stdout, 'production repair omitted its completion readback')
    require(STATE_FILE.is_file() and not STATE_FILE.is_symlink(), 'ordinary installer state was not published')
    state = json.loads(STATE_FILE.read_text('utf-8'))
    incoming_release = json.loads((INCOMING_BUNDLE / 'payload/release.json').read_text('utf-8'))['releaseId']
    require(state.get('installed') is True and state.get('releaseId') == incoming_release,
            'ordinary state does not select the incoming release')
    require(os.readlink(CURRENT) == f'releases/{incoming_release}', 'current link was not published to incoming')
    require(sha256_file(LAUNCHER) == sha256_file(INCOMING_BUNDLE / 'Install'),
            'management launcher was not replaced by the fixed incoming launcher')
    require(https_ready(), 'real pinned-certificate /readyz did not become ready')
    status = run([LAUNCHER, 'status'], timeout=120)
    require('Database service: active' in status.stdout and 'Application service: active' in status.stdout
            and 'HTTPS readiness: yes' in status.stdout, 'ordinary production status was not ready')
    validate_live_process('little-game-hub-db.service', DB_USER, SERVICE_GROUP, str(PG_BIN / 'postgres'))
    validate_live_process('little-game-hub.service', APP_USER, SERVICE_GROUP,
                          str((CURRENT / 'node/bin/node').resolve()))
    dump_after = database_dump()
    require(dump_after == dump_before, 'before/after real pg_dump bytes differ after successful repair')
    auth_after = authenticate(CURRENT.resolve(), seeded['sessionToken'])
    require(auth_after == auth_before and auth_after['sessionId'] == seeded['sessionId']
            and auth_after['playerId'] == seeded['playerId'], 'real preserved session authentication changed')
    require(identity_snapshot() == identity_before, 'config/TLS/key bytes or uid/gid/mode/mtime changed')
    require(tree_snapshot([BACKUP_ROOT / 'preexisting-backup']) == retained_before,
            'preexisting backup changed or disappeared')
    _recovery, journal = validate_snapshot_and_journal('complete')
    require(journal.get('expectedStateSha256') == sha256_file(STATE_FILE),
            'completed journal does not bind the published state bytes')
    require(journal.get('expectedStateInode') == f'{STATE_FILE.stat().st_dev}:{STATE_FILE.stat().st_ino}',
            'completed journal does not bind the published state inode')
    counts = database_counts()
    require(counts == {
        'players': 2, 'devices': 2, 'sessions': 2, 'pairingCodes': 2, 'rooms': 1,
        'matches': 1, 'commandReceipts': 1, 'botReceipts': 1, 'migrations': 6,
    }, 'preserved rows/sessions/receipts differ after successful repair')
    return {
        'mode': 'success',
        'repairCompleted': True,
        'previewReadOnlyWithoutSocket': True,
        'reviewedWireContextReusedExactly': True,
        'realIncomingFilesAndReadyChecker': True,
        'realPostgresql16PeerSocketOnly': True,
        'realPinnedCertificateHttpsReady': True,
        'ordinaryStateAndStatusReady': True,
        'beforeAfterPgDumpIdentical': True,
        'preservedSessionAuthenticatedBeforeAndAfter': True,
        'identityBytesAndMetadataPreserved': True,
        'preexistingBackupRetained': True,
        'privateVerifiedRecoverySnapshot': True,
        'completedJournal': True,
    }


def prove_rollback_after_state(
    preview: dict[str, object],
    identity_before: dict[str, tuple[object, ...]],
    dump_before: bytes,
    auth_before: dict[str, str],
    seeded: dict[str, str],
    retained_before: tuple[tuple[object, ...], ...],
) -> dict[str, object]:
    process = subprocess.Popen(
        repair_argv(preview), env=SAFE_ENV, text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        stdin=subprocess.DEVNULL, start_new_session=True,
    )
    traffic_room = None
    try:
        deadline = time.monotonic() + 180
        waiting = ADAPTER / 'post-state-gate.waiting'
        while time.monotonic() < deadline and not waiting.exists():
            if process.poll() is not None:
                stdout, stderr = process.communicate()
                del stdout
                raise ProofError('repair exited before the post-state traffic gate: ' + redact(stderr[-1200:]))
            time.sleep(0.05)
        require(waiting.exists() and STATE_FILE.is_file(), 'repair never reached its post-state failure gate')
        require(https_ready(wait_seconds=5), 'new application was not live at the post-state failure gate')
        traffic_room = create_real_traffic(seeded['deviceCredential'])
        (ADAPTER / 'post-state-gate.resume').touch(mode=0o600)
        stdout, stderr = process.communicate(timeout=150)
        del stdout
        require(process.returncode != 0, 'injected post-state status failure unexpectedly succeeded')
        require('repair failed; preserving database' in stderr, 'production repair rollback diagnostic was absent')
    finally:
        if process.poll() is None:
            try:
                os.killpg(process.pid, signal.SIGTERM)
            except ProcessLookupError:
                pass
            try:
                process.wait(timeout=80)
            except subprocess.TimeoutExpired:
                os.killpg(process.pid, signal.SIGKILL)
                process.wait(timeout=10)
    require(traffic_room is not None, 'no post-state traffic was committed')
    require(not os.path.lexists(STATE_FILE), 'rollback did not restore original state absence')
    require(os.readlink(CURRENT) == f'releases/{LEGACY_RELEASE}', 'rollback did not restore the old current link')
    require(sha256_file(LAUNCHER) == LEGACY_LAUNCHER_SHA256, 'rollback did not restore the pinned old launcher')
    require(not adapter_live('little-game-hub.service')[0], 'rollback restarted or retained the broken old application')
    recovery, _journal = validate_snapshot_and_journal('failed-stopped')
    require(recovery.exists(), 'rollback discarded recovery material')
    retry = run([INCOMING_BUNDLE / 'Install', 'preview'], check=False, timeout=120)
    require(retry.returncode != 0 and 'incomplete repair journal' in retry.stderr,
            'incomplete journal did not refuse an automatic retry')
    service('start', 'little-game-hub-db.service')
    wait_database()
    try:
        counts = database_counts()
        require(counts['rooms'] == 1 and counts['players'] == 2 and counts['sessions'] == 3
                and counts['commandReceipts'] == 1 and counts['botReceipts'] == 1 and counts['migrations'] == 6,
                'rollback did not retain old rows and the new HTTPS traffic write')
        require(psql(f"SELECT count(*) FROM sessions WHERE id='{traffic_room}'") == '1',
                'post-state HTTPS session write is absent after rollback')
        dump_after = database_dump()
        require(dump_after != dump_before, 'rollback appears to have restored the old PGDATA snapshot')
        require(authenticate((RELEASES / LEGACY_RELEASE), seeded['sessionToken']) == auth_before,
                'preserved session no longer authenticates after rollback')
    finally:
        service('stop', 'little-game-hub-db.service', check=False)
    require(identity_snapshot() == identity_before, 'rollback changed config/TLS/key identity metadata')
    require(tree_snapshot([BACKUP_ROOT / 'preexisting-backup']) == retained_before,
            'rollback changed the preexisting backup')
    actions = (ADAPTER / 'actions.log').read_text('utf-8').splitlines()
    require(actions.count('start little-game-hub.service') == 1,
            'service adapter observed an old-application restart during rollback')
    return {
        'mode': 'rollback-after-state',
        'repairCompleted': False,
        'failureInjectedOnlyAtOrdinaryPostPublicationStatus': True,
        'realHttpsWriteCommittedBeforeFailure': True,
        'publishedStateRemovedByBoundJournalIdentity': True,
        'pgdataNotRestoredAndNewTrafficRetained': True,
        'brokenOldApplicationNotRestarted': True,
        'oldManagementLinkAndLauncherRestored': True,
        'preservedSessionStillAuthenticates': True,
        'identityBytesAndMetadataPreserved': True,
        'preexistingBackupRetained': True,
        'privateRecoverySnapshotRetained': True,
        'incompleteJournalRefusesRetry': True,
    }


def prove_incomplete_ledger(
    preview: dict[str, object],
    identity_before: dict[str, tuple[object, ...]],
    dump_before: bytes,
    auth_before: dict[str, str],
    seeded: dict[str, str],
) -> dict[str, object]:
    result = run(repair_argv(preview), check=False, timeout=240)
    require(result.returncode != 0 and 'migration ledger does not exactly match' in result.stderr,
            'production repair did not refuse the incomplete real ledger')
    require(not os.path.lexists(STATE_FILE), 'ledger refusal unexpectedly published state')
    require(os.readlink(CURRENT) == f'releases/{LEGACY_RELEASE}', 'ledger refusal changed current release')
    require(sha256_file(LAUNCHER) == LEGACY_LAUNCHER_SHA256, 'ledger refusal changed old launcher')
    require(not adapter_live('little-game-hub.service')[0], 'ledger refusal started the application')
    validate_snapshot_and_journal('failed-stopped')
    service('start', 'little-game-hub-db.service')
    wait_database()
    try:
        require(database_dump() == dump_before, 'ledger refusal changed real database bytes')
        require(authenticate(RELEASES / LEGACY_RELEASE, seeded['sessionToken']) == auth_before,
                'ledger refusal changed preserved authentication')
        require(database_counts()['migrations'] == 5, 'intentional incomplete ledger was altered')
    finally:
        service('stop', 'little-game-hub-db.service', check=False)
    require(identity_snapshot() == identity_before, 'ledger refusal changed identity files')
    retry = run([INCOMING_BUNDLE / 'Install', 'preview'], check=False, timeout=120)
    require(retry.returncode != 0 and 'incomplete repair journal' in retry.stderr,
            'failed ledger repair did not block automatic retry')
    return {
        'mode': 'incomplete-ledger',
        'repairCompleted': False,
        'realFiveOfSixLedgerRefused': True,
        'applicationNeverStarted': True,
        'databaseBytesUnchangedByRepair': True,
        'preservedSessionStillAuthenticates': True,
        'identityBytesAndMetadataPreserved': True,
        'privateRecoverySnapshotRetained': True,
        'incompleteJournalRefusesRetry': True,
    }


def cleanup_adapter(created_sentinel: bool, nic_mount: Path | None) -> None:
    errors: list[str] = []
    if os.path.lexists(SYSTEMCTL_ADAPTER) and SYSTEMCTL_ADAPTER.is_symlink():
        if ADAPTER_CONFIG.is_file():
            for unit in ('little-game-hub.service', 'little-game-hub-db.service'):
                try:
                    result = service('stop', unit, check=False)
                    if result.returncode != 0 or adapter_live(unit)[0]:
                        errors.append(f'could not stop {unit}')
                except Exception:
                    errors.append(f'could not stop {unit}')
        try:
            if SYSTEMCTL_ADAPTER.resolve() == Path(__file__).resolve():
                SYSTEMCTL_ADAPTER.unlink()
        except (FileNotFoundError, RuntimeError):
            errors.append('could not remove the service transport adapter')
    if created_sentinel:
        try:
            SYSTEMD_SENTINEL.rmdir()
        except OSError:
            errors.append('could not remove the Docker systemd admission directory')
    if nic_mount is not None:
        result = run(['umount', nic_mount], check=False, timeout=20)
        if result.returncode != 0:
            errors.append('could not remove the Docker NIC admission overlay')
    if errors:
        raise ProofError('; '.join(errors))


def proof_main(arguments: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        '--mode', choices=('success', 'rollback-after-state', 'incomplete-ledger'), default='success',
        help='run one proof in one fresh disposable container',
    )
    options = parser.parse_args(arguments)
    os.umask(0o077)
    def interrupted(signum: int, _frame: object) -> None:
        raise ProofError(f'interrupted by signal {signal.Signals(signum).name}')
    for handled in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):
        signal.signal(handled, interrupted)
    created_sentinel = False
    machine_id_initialized = False
    nic_mount = None
    summary: dict[str, object] | None = None
    failure: str | None = None
    try:
        machine_id_initialized = preflight()
        network = select_docker_network()
        nic_mount = install_nic_admission(network[0])
        app, database, service_gid, installed_profile = create_accounts_and_layout(network)
        created_sentinel = install_service_adapter(options.mode, app, database, service_gid)
        create_database(database, service_gid)
        service('start', 'little-game-hub-db.service')
        wait_database()
        provision_database_and_schema()
        seeded = seed_database()
        auth_before = authenticate(RELEASES / LEGACY_RELEASE, seeded['sessionToken'])
        require(auth_before['sessionId'] == seeded['sessionId'] and auth_before['playerId'] == seeded['playerId'],
                'old runtime did not authenticate the seeded session')
        prove_old_symlink_exit()
        if options.mode == 'incomplete-ledger':
            psql("DELETE FROM server_schema_migrations WHERE name='006_viewer_membership.sql'")
            require(database_counts()['migrations'] == 5, 'could not establish the negative incomplete ledger')
        dump_before = database_dump()
        require(database_dump() == dump_before, 'unchanged real PostgreSQL dump is not deterministic')
        identity_before = identity_snapshot()
        retained_before = tree_snapshot([BACKUP_ROOT / 'preexisting-backup'])
        service('stop', 'little-game-hub-db.service')
        require(not os.path.lexists(SOCKET_DIR), 'stopped preview setup retained its runtime socket directory')
        preview = preview_and_assert_read_only(network)

        if options.mode == 'success':
            summary = prove_success(
                preview, identity_before, dump_before, auth_before, seeded, retained_before,
            )
        elif options.mode == 'rollback-after-state':
            summary = prove_rollback_after_state(
                preview, identity_before, dump_before, auth_before, seeded, retained_before,
            )
        else:
            summary = prove_incomplete_ledger(
                preview, identity_before, dump_before, auth_before, seeded,
            )
        summary.update({
            'ok': True,
            'legacyRelease': LEGACY_RELEASE,
            'incomingRelease': json.loads((INCOMING_BUNDLE / 'payload/release.json').read_text())['releaseId'],
            'legacyInstalledManifestSha256': LEGACY_MANIFEST_SHA256,
            'legacyInstalledTreeProfileSha256': installed_profile,
            'readOnlyLegacyAndIncomingBundleMounts': True,
            'productionFixedPaths': True,
            'realDedicatedAccounts': True,
            'initialSixOldMigrationsApplied': True,
            'realLegacyRowsSessionsReceiptsAndCredentials': True,
            'oldCurrentSymlinkCliExitZeroAndNotReady': True,
            'oldManagementLauncherExecuted': False,
            'productionInstallerTestMode': 0,
            'containerMachineIdInitializedForDisposableGuest': machine_id_initialized,
            'limitations': {
                'dockerPrivateNicAdmission': (
                    'one actual ip-reported RFC1918/default-route Docker interface plus a narrow sysfs '
                    'device/driver admission overlay; not physical-NIC proof'
                ),
                'serviceTransportAdapter': (
                    'exact validated unit bytes/argv/users/groups with observed live processes; not systemd semantics proof'
                ),
                'notProved': ['physical NIC', 'real systemd', 'polkit', 'host firewall/router', 'phone'],
            },
        })
    except Exception as error:
        failure = redact(str(error))
    finally:
        try:
            cleanup_adapter(created_sentinel, nic_mount)
        except Exception as error:
            cleanup_failure = 'process/adapter cleanup failed: ' + redact(str(error))
            failure = f'{failure}; {cleanup_failure}' if failure else cleanup_failure
    if failure is not None:
        print(json.dumps({
            'ok': False,
            'error': failure,
            'limitations': 'disposable Docker proof; no claim of physical NIC, real systemd, polkit, firewall/router, or phone',
        }, sort_keys=True), file=sys.stderr)
        return 1
    require(summary is not None, 'proof produced no result')
    summary['serviceProcessesCleanedFinally'] = True
    print(json.dumps(summary, indent=2, sort_keys=True))
    return 0


if Path(sys.argv[0]).name == 'systemctl':
    raise SystemExit(systemctl_main(sys.argv[1:]))

if __name__ == '__main__':
    raise SystemExit(proof_main(sys.argv[1:]))
