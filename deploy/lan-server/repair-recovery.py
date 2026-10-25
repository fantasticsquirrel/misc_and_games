#!/usr/bin/python3 -I
"""Read-only admission of the exact published test.4 failed-stopped repair.

This validates recovery evidence, NOT a host installation. The installer must
also validate its pinned legacy code/units/accounts/config, prove the database
cleanly offline, bind this result to the reviewed preview, and recheck it under
its transaction lock. Nothing here changes or deletes an old journal/snapshot.
The command line has fixed production paths; Python-callable paths/owner are
solely for disposable tests, not environment-variable or command-line seams.
"""
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import sys

BACKUP_ROOT = Path('/var/backups/little-game-hub')
STATE_FILE = Path('/var/lib/little-game-hub/installer-state.json')
LEGACY_RELEASE = '0.1.14-ae087c077ef8d0b8'
FAILED_RELEASE = '0.1.14-e809784124688e52'
LEGACY_LAUNCHER_SHA = '653bd7039008987fbe7eafe8208f60f3beb06728cea447589cf13f8d6106b55a'
BINDING = 'operator-confirmed-original-host-new-management-binding'
FIELDS = frozenset(('schemaVersion', 'kind', 'phase', 'hostFingerprint',
                    'inputFingerprint', 'identityFingerprint', 'oldRelease',
                    'newRelease', 'expectedStateSha256', 'expectedStateInode',
                    'snapshotSha256', 'originalState', 'binding'))
HEX = re.compile(r'[0-9a-f]{64}\Z')
DIRECTORY = re.compile(r'repair-[0-9]{8}T[0-9]{6}Z\.[A-Za-z0-9]{8}\Z')


class Refusal(ValueError):
    pass


def _json_pairs(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise Refusal('duplicate recovery journal field')
        result[key] = value
    return result


def _reject_constant(_):
    raise Refusal('invalid recovery journal number')


def _owned_directory(path, owner, mode=None, *, parent_fd=None):
    flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC
    fd = os.open(path, flags, dir_fd=parent_fd)
    try:
        info = os.fstat(fd)
        actual = stat.S_IMODE(info.st_mode)
        if info.st_uid != owner or actual & 0o022 or (mode is not None and actual != mode):
            raise Refusal('unsafe recovery directory ownership or permissions')
        return fd
    except BaseException:
        os.close(fd)
        raise


def _file(parent, name, owner, mode, *, maximum=None, collect=False):
    fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_CLOEXEC | os.O_NONBLOCK, dir_fd=parent)
    try:
        before = os.fstat(fd)
        if (not stat.S_ISREG(before.st_mode) or before.st_uid != owner
                or before.st_nlink != 1 or stat.S_IMODE(before.st_mode) != mode):
            raise Refusal('unsafe recovery file ownership, links, type or permissions')
        if maximum is not None and before.st_size > maximum:
            raise Refusal('oversized recovery metadata')
        digest = hashlib.sha256()
        chunks = []
        size = 0
        while True:
            chunk = os.read(fd, 1024 * 1024)
            if not chunk:
                break
            size += len(chunk)
            if maximum is not None and size > maximum:
                raise Refusal('oversized recovery metadata')
            digest.update(chunk)
            if collect:
                chunks.append(chunk)
        after = os.fstat(fd)
        attrs = ('st_dev', 'st_ino', 'st_mode', 'st_uid', 'st_gid', 'st_nlink',
                 'st_size', 'st_mtime_ns', 'st_ctime_ns')
        if size != before.st_size or any(getattr(before, a) != getattr(after, a) for a in attrs):
            raise Refusal('recovery file changed during verification')
        return digest.hexdigest(), b''.join(chunks)
    finally:
        os.close(fd)


def inspect_journal(backup_root, directory, host_fingerprint, identity_fingerprint,
                    *, state_file=STATE_FILE, owner=0):
    """Return immutable evidence fingerprints; caller must validate live host."""
    if not isinstance(directory, str) or not DIRECTORY.fullmatch(directory):
        raise Refusal('unrecognized recovery directory name')
    if not all(isinstance(v, str) and HEX.fullmatch(v) for v in (host_fingerprint, identity_fingerprint)):
        raise Refusal('invalid live recovery fingerprints')
    if os.path.lexists(state_file):
        raise Refusal('failed-repair recovery requires genuinely absent installer state')
    root_fd = _owned_directory(backup_root, owner)
    try:
        directory_fd = _owned_directory(directory, owner, 0o700, parent_fd=root_fd)
        try:
            journal_sha, raw = _file(directory_fd, 'journal.json', owner, 0o600, maximum=16384, collect=True)
            value = json.loads(raw.decode('utf-8'), object_pairs_hook=_json_pairs, parse_constant=_reject_constant)
            if not isinstance(value, dict) or set(value) != FIELDS:
                raise Refusal('unrecognized recovery journal schema')
            if type(value['schemaVersion']) is not int or value['schemaVersion'] != 1:
                raise Refusal('unrecognized recovery journal version')
            expected = {'kind': 'legacy-partial-repair', 'phase': 'failed-stopped',
                        'oldRelease': LEGACY_RELEASE, 'newRelease': FAILED_RELEASE,
                        'originalState': 'absent', 'binding': BINDING,
                        'expectedStateSha256': '', 'expectedStateInode': ''}
            if any(value[k] != v for k, v in expected.items()):
                raise Refusal('only the exact pre-publication test.4 failed-stopped repair can be reviewed')
            for name in ('hostFingerprint', 'inputFingerprint', 'identityFingerprint', 'snapshotSha256'):
                if not isinstance(value[name], str) or not HEX.fullmatch(value[name]):
                    raise Refusal('invalid recovery journal fingerprint')
            if value['hostFingerprint'] != host_fingerprint or value['identityFingerprint'] != identity_fingerprint:
                raise Refusal('failed repair belongs to changed host or identities')
            snapshot_fd = _owned_directory('snapshot', owner, 0o500, parent_fd=directory_fd)
            try:
                snapshot_sha, _ = _file(snapshot_fd, 'recovery.tar', owner, 0o400)
                if snapshot_sha != value['snapshotSha256']:
                    raise Refusal('failed-repair snapshot digest mismatch')
                launcher_sha, _ = _file(snapshot_fd, 'management-launcher', owner, 0o400)
                if launcher_sha != LEGACY_LAUNCHER_SHA:
                    raise Refusal('failed-repair snapshot launcher is not the pinned legacy launcher')
                link = os.stat('current-link', dir_fd=snapshot_fd, follow_symlinks=False)
                if not stat.S_ISLNK(link.st_mode) or link.st_uid != owner or link.st_nlink != 1:
                    raise Refusal('unsafe snapshot current link')
                if os.readlink('current-link', dir_fd=snapshot_fd) != 'releases/' + LEGACY_RELEASE:
                    raise Refusal('snapshot current link is not the pinned legacy target')
            finally:
                os.close(snapshot_fd)
            # Historical input included original inodes; rollback replaces the
            # launcher/link inodes. It cannot equal current input. Bind both the
            # immutable journal digest and newly revalidated live input instead.
            if os.path.lexists(state_file):
                raise Refusal('installer state appeared during recovery inspection')
            return {'directory': directory, 'journalSha256': journal_sha,
                    'snapshotSha256': snapshot_sha, 'priorInputFingerprint': value['inputFingerprint']}
        finally:
            os.close(directory_fd)
    finally:
        os.close(root_fd)


def main(arguments):
    if os.geteuid() != 0:
        raise Refusal('recovery evidence inspection requires installer authorization')
    if len(arguments) != 3:
        raise Refusal('expected recovery basename and current host/identity fingerprints')
    result = inspect_journal(BACKUP_ROOT, *arguments)
    print(json.dumps(result, sort_keys=True, separators=(',', ':')))


if __name__ == '__main__':
    try:
        main(sys.argv[1:])
    except (Refusal, OSError, UnicodeError, json.JSONDecodeError) as error:
        print('Repair recovery refused: ' + str(error), file=sys.stderr)
        sys.exit(1)
