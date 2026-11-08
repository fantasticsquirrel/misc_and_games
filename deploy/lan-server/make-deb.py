#!/usr/bin/env python3
"""Build a native Ubuntu desktop package from an already-built verified LAN bundle.

Does not install packages, deploy/start a server, touch existing data, or publish.
The resulting .deb installs only a GUI, narrow polkit actions and immutable bundle.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import stat
import subprocess
import sys
import tarfile
import tempfile
import xml.etree.ElementTree as ET

SOURCE = Path(__file__).resolve().parents[2]
PACKAGE = 'little-game-hub-host'
PREFIX = Path('usr/lib/little-game-hub-host')
MAX_EXPANDED = 512 * 1024 * 1024
MAX_FILES = 20000
NODE_VERSION = '22.23.4'
# Independently obtained from the official archive after verifying its pinned SHA-256.
# This compares bytes without executing an incoming bundle's binary during packaging.
NODE_EXECUTABLE_SHA256 = '94efd062ed066c1a0b332e18249859c905e920eeada5df55d24c99b919629a90'
SOURCE_INPUTS = ['package.json', 'package-lock.json', 'server', 'packages', 'deploy/lan-server', 'docs/multiplayer/OPERATIONS.md', 'docs/multiplayer/QUICKSTART.md', 'THIRD_PARTY_NOTICES.md']
GAMES = ['battleship.naval.v1', 'capture-globe.conquest.v1', 'checkers.american.v1', 'chess.casual.v1']
MIGRATIONS = ['001_phase_b.sql', '002_match_lifecycle.sql', '003_operations_readiness.sql', '004_capture_globe.sql', '005_multiplayer_consent.sql', '006_viewer_membership.sql', '007_pairing_requests.sql']
DESKTOP = '''[Desktop Entry]
Version=1.0
Type=Application
Name=Little Game Hub Host Setup
Comment=Set up and manage a private household game server
Exec=/usr/bin/little-game-hub-host
Icon=applications-games
Terminal=false
Categories=Game;
Keywords=games;LAN;server;Capture;Chess;Checkers;
StartupNotify=true
'''
POLICY = '''<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE policyconfig PUBLIC "-//freedesktop//DTD PolicyKit Policy Configuration 1.0//EN" "http://www.freedesktop.org/standards/PolicyKit/1/policyconfig.dtd">
<policyconfig>
  <vendor>Little Game Hub</vendor>
  <action id="com.fantasticsquirrel.little-game-hub-host.manage">
    <description>Set up or manage the Little Game Hub private LAN server</description>
    <message>Administrator approval is required for this local game-server operation.</message>
    <icon_name>applications-games</icon_name>
    <defaults>
      <allow_any>no</allow_any>
      <allow_inactive>no</allow_inactive>
      <allow_active>auth_admin</allow_active>
    </defaults>
    <annotate key="org.freedesktop.policykit.exec.path">/usr/lib/little-game-hub-host/admin</annotate>
  </action>
  <action id="com.fantasticsquirrel.little-game-hub-host.status">
    <description>Read basic Little Game Hub host status</description>
    <message>Basic status is available only to an active local desktop session.</message>
    <icon_name>applications-games</icon_name>
    <defaults>
      <allow_any>no</allow_any>
      <allow_inactive>no</allow_inactive>
      <allow_active>yes</allow_active>
    </defaults>
    <annotate key="org.freedesktop.policykit.exec.path">/usr/lib/little-game-hub-host/public-status</annotate>
  </action>
  <action id="com.fantasticsquirrel.little-game-hub-host.devices">
    <description>Create one-time device pairing codes</description>
    <message>Administrator approval briefly unlocks one-time pairing-code creation in this host window (usually about five minutes). Read-only refreshes do not grant this authority.</message>
    <icon_name>applications-games</icon_name>
    <defaults>
      <allow_any>no</allow_any>
      <allow_inactive>no</allow_inactive>
      <allow_active>auth_admin_keep</allow_active>
    </defaults>
    <annotate key="org.freedesktop.policykit.exec.path">/usr/lib/little-game-hub-host/device-admin</annotate>
  </action>
  <action id="com.fantasticsquirrel.little-game-hub-host.local-view">
    <description>Read local device activity and pending pairing requests</description>
    <message>Read-only device names and pending requests are visible to the active local desktop user. This does not authorize pairing or server controls.</message>
    <defaults>
      <allow_any>no</allow_any>
      <allow_inactive>no</allow_inactive>
      <allow_active>yes</allow_active>
    </defaults>
    <annotate key="org.freedesktop.policykit.exec.path">/usr/lib/little-game-hub-host/local-view</annotate>
  </action>
</policyconfig>
'''
LAUNCHER = '''#!/bin/sh
# GUI remains unprivileged. A narrow fixed-path pkexec helper performs admin work.
exec /usr/bin/python3 -I /usr/lib/little-game-hub-host/gui.py "$@"
'''
README = '''Little Game Hub Host — Ubuntu 24.04 amd64 developer test package

Open this .deb in Ubuntu App Center and approve installation. Then open
Little Game Hub Host Setup from the application menu. Click Check this computer,
review the actual detected private LAN and package changes, and choose Set up
or Update. No source build, extracted download or terminal is needed.

This package does NOT deploy a server in a package-manager script. Removing or
purging this UI package does NOT stop, uninstall or erase the separately managed
server, its games, pairing credentials, certificates, configuration or backups.
The installed server and its management tool remain available. Reinstall the GUI
package if needed. Explicit server removal remains the documented administrator
operation; it preserves data by default. No automatic purge is provided.

Only Ubuntu 24.04 amd64 physical private-LAN hosts are supported. Administrator
approval, the installer's network/identity safeguards, and deliberate pairing
are retained. Missing PostgreSQL tools are offered through the existing guarded
Ubuntu provisioning flow, NOT a package dependency that creates a global cluster.
No firewall/router changes or public internet exposure are made.

Requires a matching protocol-3 Android app. This is a developer test candidate,
not a signed/production-cleared household upgrade. Package installation and GUI
simulation do not establish physical-phone or real target-host service proof.
'''


class PackageError(Exception):
    pass


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def git_identity(source_root: Path) -> tuple[str, str]:
    def git(*args):
        result = subprocess.run(['git', '-c', 'safe.directory=' + str(source_root), '-C', str(source_root), *args], capture_output=True, text=True)
        if result.returncode:
            raise PackageError('package source must be a readable Git checkout: ' + result.stderr.strip())
        return result.stdout.strip()
    return git('rev-parse', 'HEAD'), ('modified' if git('status', '--porcelain', '--untracked-files=all', '--', *SOURCE_INPUTS) else 'clean')


def source_fingerprint(source_root: Path) -> str:
    result = subprocess.run(['git', '-c', 'safe.directory=' + str(source_root), '-C', str(source_root), 'ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', *SOURCE_INPUTS], capture_output=True)
    if result.returncode:
        raise PackageError('cannot enumerate source inputs')
    fingerprint = hashlib.sha256()
    for name in sorted(set(result.stdout.decode().split('\0')) - {''}):
        path = source_root / name
        fingerprint.update(name.encode() + b'\0')
        if path.is_symlink():
            raise PackageError('source input symlinks are not supported: ' + name)
        fingerprint.update((digest(path) if path.is_file() else 'missing').encode())
    return fingerprint.hexdigest()


def assemble_expected_runtime(source_root: Path, destination: Path) -> None:
    """Recompile/reassemble canonical source, not code supplied by the bundle."""
    env = dict(os.environ)
    env.pop('NODE_OPTIONS', None)
    env.pop('NODE_PATH', None)
    for args in (['npm', 'run', 'build', '--workspace', 'server'],
                 ['node', str(source_root / 'deploy/lan-server/assemble-runtime.mjs'), str(source_root), str(destination)]):
        result = subprocess.run(args, cwd=source_root, env=env, capture_output=True, text=True, timeout=300)
        if result.returncode:
            raise PackageError('canonical runtime reassembly failed: ' + result.stderr[-4000:])


def validate_source_runtime(bundle: Path, source_root: Path, metadata: dict) -> None:
    revision, tree_state = git_identity(source_root)
    input_fingerprint = source_fingerprint(source_root)
    if metadata['sourceRevision'] != revision or metadata['sourceTreeState'] != tree_state:
        raise PackageError('bundle source revision/tree state differs from the independently inspected source checkout')
    mappings = {
        'Install': 'deploy/lan-server/Install', 'Host': 'deploy/lan-server/Host',
        'payload/runtime/desktop/repair-recovery.py': 'deploy/lan-server/repair-recovery.py',
        'payload/runtime/desktop/host.py': 'deploy/lan-server/desktop/host.py',
        'payload/runtime/desktop/little-game-hub-host.desktop': 'deploy/lan-server/desktop/little-game-hub-host.desktop',
        'payload/docs/UBUNTU-HOST.md': 'deploy/lan-server/desktop/README.md',
        'payload/docs/OPERATIONS.md': 'docs/multiplayer/OPERATIONS.md',
        'payload/docs/QUICKSTART.md': 'docs/multiplayer/QUICKSTART.md',
        'payload/THIRD_PARTY_NOTICES.md': 'THIRD_PARTY_NOTICES.md',
    }
    for bundled, original in mappings.items():
        if (bundle / bundled).read_bytes() != (source_root / original).read_bytes():
            raise PackageError('bundled first-party file differs from source: ' + bundled)
    required = ['server/dist/src/cli.js', 'server/dist/src/admin-cli.js', 'server/dist/src/pairing-requests-cli.js', 'server/dist/src/device-status-cli.js', 'server/dist/src/device-status.js', 'server/dist/src/operations-cli.js', 'server/dist/src/repair-check-cli.js', 'server/dist/src/schema.js', 'server/dist/src/modules.js', 'server/package.json', 'schema-migrations.json', 'runtime-games.json', 'runtime-protocol.json', 'runtime-dependencies.json']
    required += ['server/migrations/' + name for name in MIGRATIONS]
    for name in required:
        if not (bundle / 'payload/runtime' / name).is_file():
            raise PackageError('required runtime payload is missing: ' + name)
    runtime = bundle / 'payload/runtime'
    if json.loads((runtime / 'schema-migrations.json').read_text()) != MIGRATIONS or json.loads((runtime / 'runtime-games.json').read_text()) != GAMES or json.loads((runtime / 'runtime-protocol.json').read_text()) != {'protocolVersion': 3}:
        raise PackageError('runtime registry/protocol/ledger does not match declared release')
    node = runtime / 'node/bin/node'
    if not node.is_file() or digest(node) != NODE_EXECUTABLE_SHA256:
        raise PackageError('Node executable does not match the independently verified official Linux amd64 runtime')
    with tempfile.TemporaryDirectory(prefix='lgh-expected-runtime-') as temporary:
        expected = Path(temporary) / 'runtime'
        assemble_expected_runtime(source_root, expected)
        actual_files = {str(p.relative_to(runtime)): digest(p) for p in runtime.rglob('*') if p.is_file() and p.relative_to(runtime).parts[0] not in ('node', 'desktop')}
        expected_files = {str(p.relative_to(expected)): digest(p) for p in expected.rglob('*') if p.is_file()}
        if actual_files != expected_files:
            different = sorted(k for k in set(actual_files) | set(expected_files) if actual_files.get(k) != expected_files.get(k))
            raise PackageError('runtime differs from canonical source reassembly: ' + ', '.join(different[:8]))
    if git_identity(source_root) != (revision, tree_state) or source_fingerprint(source_root) != input_fingerprint:
        raise PackageError('source changed during package validation')


def extract_bundle(archive: Path, destination: Path) -> Path:
    """Extract only bounded regular files/directories under the one known root."""
    with tarfile.open(archive, 'r:gz') as source:
        members = source.getmembers()
        if len(members) > MAX_FILES or sum(m.size for m in members) > MAX_EXPANDED:
            raise PackageError('bundle exceeds the package build size/file-count boundary')
        seen = set()
        for member in members:
            name = member.name.rstrip('/')
            parts = PurePosixPath(name).parts
            if (not parts or parts[0] != 'little-game-hub-lan' or
                    name.startswith('/') or any(p in ('.', '..') for p in parts) or
                    '\\' in name or name in seen or
                    not re.fullmatch(r'[A-Za-z0-9@._/+:-]+', name) or
                    not (member.isfile() or member.isdir()) or member.mode & 0o7022):
                raise PackageError('archive contains unsafe paths, modes, duplicates or links')
            seen.add(name)
        if destination.exists() and any(destination.iterdir()):
            raise PackageError('extraction destination must be empty')
        destination.mkdir(parents=True, exist_ok=True)
        # Do not trust tar ownership, executable bits or extraction filter defaults.
        for member in sorted(members, key=lambda m: len(PurePosixPath(m.name).parts)):
            target = destination / member.name
            if member.isdir():
                target.mkdir(parents=True, exist_ok=True)
                target.chmod(0o755)
            else:
                target.parent.mkdir(parents=True, exist_ok=True)
                payload = source.extractfile(member)
                if payload is None:
                    raise PackageError('missing regular archive member data')
                with target.open('xb') as out:
                    shutil.copyfileobj(payload, out)
                target.chmod(0o755 if member.mode & 0o111 else 0o644)
    return destination / 'little-game-hub-lan'


def validate_bundle(bundle: Path, source_root: Path) -> dict:
    if bundle.is_symlink() or not bundle.is_dir():
        raise PackageError('bundle must be a real directory')
    paths = list(bundle.rglob('*'))
    if len(paths) > MAX_FILES:
        raise PackageError('bundle contains too many files')
    for path in paths:
        info = path.lstat()
        if path.is_symlink() or not (stat.S_ISDIR(info.st_mode) or stat.S_ISREG(info.st_mode)):
            raise PackageError('bundle contains a link or special file')
        if stat.S_ISREG(info.st_mode) and (info.st_nlink != 1 or info.st_mode & 0o7022):
            raise PackageError('bundle contains hard links or unsafe permissions')
    manifest = bundle / 'MANIFEST.sha256'
    try:
        records = {}
        for line in manifest.read_text().splitlines():
            match = re.fullmatch(r'([0-9a-f]{64})  (Install|Host|payload/[A-Za-z0-9@._/+:-]+)', line)
            if not match or any(p in ('.', '..') for p in PurePosixPath(match[2]).parts) or match[2] in records:
                raise PackageError('invalid/duplicate manifest record')
            records[match[2]] = match[1]
        actual = {str(path.relative_to(bundle)) for path in paths if path.is_file() and path != manifest}
        if actual != set(records):
            raise PackageError('manifest does not exactly enumerate the bundle')
        if sum((bundle / name).stat().st_size for name in records) > MAX_EXPANDED:
            raise PackageError('expanded bundle too large')
        for name, expected in records.items():
            if digest(bundle / name) != expected:
                raise PackageError('bundle checksum mismatch: ' + name)
        metadata = json.loads((bundle / 'payload/release.json').read_text())
        if (metadata.get('schemaVersion') != 1 or metadata.get('protocolVersion') != 3 or
                metadata.get('supportedGames') != GAMES or metadata.get('schemaMigrations') != MIGRATIONS or
                metadata.get('bundledNodeVersion') != NODE_VERSION or
                metadata.get('sourceTreeState') not in ('clean', 'modified') or
                not re.fullmatch(r'[0-9a-f]{40}', metadata.get('sourceRevision', ''))):
            raise PackageError('bundle is not the reviewed protocol-3 runtime/game/migration candidate')
        package_version(metadata)
        validate_source_runtime(bundle, source_root, metadata)
        for name in ('gui.py', 'admin', 'public-status', 'device-admin', 'local-view'):
            path = source_root / 'deploy/lan-server/desktop' / name
            if not path.is_file() or path.is_symlink() or path.stat().st_mode & 0o022:
                raise PackageError('missing/unsafe graphical package source: ' + name)
    except (OSError, ValueError, TypeError) as error:
        raise PackageError('cannot validate bundle: ' + str(error)) from error
    return metadata


def package_version(metadata: dict, package_digest: str | None = None) -> str:
    application = metadata.get('applicationVersion', '')
    release = metadata.get('releaseId', '')
    epoch = metadata.get('sourceDateEpoch')
    if (not isinstance(application, str) or not re.fullmatch(r'[0-9]+\.[0-9]+\.[0-9]+', application) or
            not isinstance(release, str) or not re.fullmatch(re.escape(application) + r'-[0-9a-f]{16}', release) or
            type(epoch) is not int or epoch < 0):
        raise PackageError('invalid application/release identity or source epoch')
    suffix = package_digest[:12] if package_digest else release.rsplit('-', 1)[1]
    if not re.fullmatch(r'[0-9a-f]+', suffix):
        raise PackageError('invalid package digest')
    return f'{application}+test.{epoch}.{suffix}'


def build_package(bundle: Path, source_root: Path, output: Path) -> Path:
    metadata = validate_bundle(bundle, source_root)
    verified_inputs = source_fingerprint(source_root)
    bundle_executables = [p.relative_to(bundle) for p in bundle.rglob('*') if p.is_file() and p.stat().st_mode & 0o111]
    desktop = source_root / 'deploy/lan-server/desktop'
    gui_bytes = (desktop / 'gui.py').read_bytes()
    admin_bytes = (desktop / 'admin').read_bytes()
    status_bytes = (desktop / 'public-status').read_bytes()
    device_bytes = (desktop / 'device-admin').read_bytes()
    view_bytes = (desktop / 'local-view').read_bytes()
    identity = hashlib.sha256((bundle / 'MANIFEST.sha256').read_bytes() + gui_bytes + admin_bytes + status_bytes + device_bytes + view_bytes + Path(__file__).read_bytes()).hexdigest()
    version = package_version(metadata, identity)
    output.mkdir(parents=True, exist_ok=True)
    target = output / f'{PACKAGE}_{version}_amd64.deb'
    if target.exists():
        raise PackageError('refusing to overwrite an existing package; choose an empty output directory')
    epoch = metadata['sourceDateEpoch']
    with tempfile.TemporaryDirectory(prefix='lgh-native-package-') as temporary:
        stage = Path(temporary) / 'stage'
        base = stage / PREFIX
        base.mkdir(parents=True)
        shutil.copytree(bundle, base / 'bundle', symlinks=False)
        (base / 'gui.py').write_bytes(gui_bytes)
        (base / 'admin').write_bytes(admin_bytes)
        (base / 'public-status').write_bytes(status_bytes)
        (base / 'device-admin').write_bytes(device_bytes)
        (base / 'local-view').write_bytes(view_bytes)
        # Preserve the exact former terminal-launcher template for safe per-user migration.
        old_template = desktop / 'little-game-hub-host.desktop'
        if old_template.is_file():
            (base / 'legacy-terminal.desktop').write_bytes(old_template.read_bytes())
        def write(relative: str, content: str) -> Path:
            path = stage / relative
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(content)
            return path
        write('usr/bin/little-game-hub-host', LAUNCHER)
        write('usr/share/applications/com.fantasticsquirrel.LittleGameHubHost.desktop', DESKTOP)
        write('usr/share/polkit-1/actions/com.fantasticsquirrel.little-game-hub-host.policy', POLICY)
        write('usr/share/doc/little-game-hub-host/README', README)
        for name in ('THIRD_PARTY_NOTICES.md', 'LICENSE', 'LICENSE.md'):
            if (source_root / name).is_file():
                shutil.copyfile(source_root / name, stage / 'usr/share/doc/little-game-hub-host' / name)
        provenance = {
            'packageVersion': version, 'bundle': metadata,
            'bundleManifestSha256': digest(bundle / 'MANIFEST.sha256'),
            'guiSha256': hashlib.sha256(gui_bytes).hexdigest(),
            'adminSha256': hashlib.sha256(admin_bytes).hexdigest(),
            'publicStatusSha256': hashlib.sha256(status_bytes).hexdigest(),
            'deviceAdminSha256': hashlib.sha256(device_bytes).hexdigest(),
            'localViewSha256': hashlib.sha256(view_bytes).hexdigest(),
            'packagerSha256': digest(Path(__file__)),
            'verifiedSourceInputsSha256': verified_inputs,
            'sourceVerification': 'Git revision/tree state, first-party source byte mapping, canonical runtime reassembly and independently pinned official Node executable',
            'packageSafety': 'GUI package only; no privileged package lifecycle or server/data mutations; separate first-run approval required',
        }
        write(str(PREFIX / 'package-provenance.json'), json.dumps(provenance, indent=2) + '\n')
        control = stage / 'DEBIAN'
        control.mkdir()
        size_kib = (sum(p.stat().st_size for p in stage.rglob('*') if p.is_file()) + 1023) // 1024
        write('DEBIAN/control', f'''Package: {PACKAGE}
Version: {version}
Section: games
Priority: optional
Architecture: amd64
Maintainer: Little Game Hub developers <fantasticsquirrel@users.noreply.github.com>
Installed-Size: {size_kib}
Depends: python3 (>= 3.12), python3-gi, python3-gi-cairo, python3-qrcode (>= 7.4.2), gir1.2-gtk-3.0, pkexec, polkitd, jq, openssl, curl, iproute2, util-linux, systemd
Description: Graphical private-LAN host setup for Little Game Hub (test candidate)
 Ubuntu 24.04 amd64 desktop setup and host controls for Capture the Globe,
 Checkers and Chess. Server deployment requires separate first-run approval.
 Existing games, pairing identities and configuration are preserved.
''')
        files = sorted(p for p in stage.rglob('*') if p.is_file() and 'DEBIAN' not in p.relative_to(stage).parts)
        write('DEBIAN/md5sums', ''.join(f'{hashlib.md5(p.read_bytes(), usedforsecurity=False).hexdigest()}  {p.relative_to(stage)}\n' for p in files))
        # Normalize metadata independently of source checkout ownership/umask.
        for path in stage.rglob('*'):
            path.chmod(0o755 if path.is_dir() else 0o644)
        for relative in bundle_executables:
            (base / 'bundle' / relative).chmod(0o755)
        for path in (stage / 'usr/bin/little-game-hub-host', base / 'admin', base / 'public-status', base / 'device-admin', base / 'local-view', base / 'bundle/Install', base / 'bundle/Host', base / 'bundle/payload/runtime/node/bin/node'):
            path.chmod(0o755)
        if source_fingerprint(source_root) != verified_inputs:
            raise PackageError('source changed during package assembly')
        for path in [stage, *stage.rglob('*')]:
            os.utime(path, (epoch, epoch))
        ET.fromstring(POLICY)
        env = {'PATH': '/usr/bin:/bin', 'SOURCE_DATE_EPOCH': str(epoch), 'LC_ALL': 'C.UTF-8'}
        result = subprocess.run(['/usr/bin/dpkg-deb', '--root-owner-group', '-Zxz', '-z6', '--build', str(stage), str(target)], env=env, capture_output=True, text=True)
        if result.returncode:
            raise PackageError('dpkg-deb failed: ' + result.stderr.strip())
    target.chmod(0o644)
    checksum = Path(str(target) + '.sha256')
    checksum.write_text(f'{digest(target)}  {target.name}\n')
    checksum.chmod(0o644)
    return target


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('bundle', type=Path, help='fresh verified little-game-hub-lan-*.tar.gz')
    parser.add_argument('output', type=Path, nargs='?', default=SOURCE / 'artifacts/native')
    args = parser.parse_args(argv)
    try:
        if os.geteuid() == 0:
            raise PackageError('run the package build as an unprivileged user, never root/sudo')
        if not shutil.which('dpkg-deb'):
            raise PackageError('dpkg-deb is required on the build machine')
        with tempfile.TemporaryDirectory(prefix='lgh-native-input-') as temporary:
            bundle = extract_bundle(args.bundle.resolve(strict=True), Path(temporary) / 'input')
            package = build_package(bundle, SOURCE, args.output.resolve())
        print(package)
        print(str(package) + '.sha256')
        return 0
    except (PackageError, OSError, tarfile.TarError) as error:
        print('Native package build refused: ' + str(error), file=sys.stderr)
        return 1


if __name__ == '__main__':
    raise SystemExit(main())
