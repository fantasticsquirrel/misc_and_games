#!/usr/bin/python3
"""Exercise the real Install only inside its acknowledged disposable fake-host."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

REPO = Path(__file__).resolve().parents[3]
INSTALL = REPO / 'deploy/lan-server/Install'
MIGRATIONS = ['001_phase_b.sql', '002_match_lifecycle.sql', '003_operations_readiness.sql',
              '004_capture_globe.sql', '005_multiplayer_consent.sql', '006_viewer_membership.sql', '007_pairing_requests.sql']
GAMES = ['battleship.naval.v1', 'capture-globe.conquest.v1', 'checkers.american.v1', 'chess.casual.v1']


def fingerprint(root):
    records = []
    for path in sorted(root.rglob('*')):
        info = path.lstat()
        records.append((str(path.relative_to(root)), info.st_mode, info.st_uid, info.st_gid,
                        info.st_mtime_ns, os.readlink(path) if path.is_symlink() else
                        hashlib.sha256(path.read_bytes()).hexdigest() if path.is_file() else None))
    return records


class PreviewTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='lgh-installer-test.', dir='/tmp')
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.host = self.root / 'host'
        for directory in ('etc', 'usr/lib', 'usr/sbin', 'var/tmp', 'sys/class/net/lan0/device/driver',
                          'fake-postgresql/bin'):
            (self.host / directory).mkdir(parents=True, exist_ok=True)
        (self.host / 'usr/lib/os-release').write_text('ID=ubuntu\nVERSION_ID="24.04"\n')
        (self.host / 'etc/os-release').symlink_to('../usr/lib/os-release')
        (self.host / 'etc/machine-id').write_text('1' * 32 + '\n')
        self.address = self.host / 'network-addresses.json'
        self.address.write_text(json.dumps([dict(ifname='lan0', addr_info=[dict(family='inet', scope='global',
                                                 local='192.168.50.10', prefixlen=24)])]))
        (self.host / 'network-routes.json').write_text('[{"dst":"default","gateway":"192.168.50.1","dev":"lan0"}]')
        self.bundle = self.make_bundle('bundle', '0.1.14-1111111111111111')

    def manifest(self, bundle):
        files = [p for p in bundle.rglob('*') if p.is_file() and p.name != 'MANIFEST.sha256']
        (bundle / 'MANIFEST.sha256').write_text(''.join(hashlib.sha256(p.read_bytes()).hexdigest() +
                  '  ' + str(p.relative_to(bundle)) + '\n' for p in sorted(files)))

    def make_bundle(self, name, release):
        bundle = self.root / name
        runtime = bundle / 'payload/runtime'
        for directory in ('server/dist/src', 'server/migrations', 'node/bin', 'desktop'):
            (runtime / directory).mkdir(parents=True, exist_ok=True)
        (bundle / 'payload/docs').mkdir()
        shutil.copy2(INSTALL, bundle / 'Install')
        shutil.copy2(REPO / 'deploy/lan-server/Host', bundle / 'Host')
        shutil.copy2(REPO / 'deploy/lan-server/repair-recovery.py', runtime / 'desktop/repair-recovery.py')
        for name in ('cli.js', 'admin-cli.js', 'pairing-requests-cli.js', 'device-status-cli.js', 'device-status.js', 'operations-cli.js', 'repair-check-cli.js', 'schema.js'):
            (runtime / 'server/dist/src' / name).write_text('// disposable fixture\n')
        (runtime / 'server/package.json').write_text('{"type":"module"}\n')
        for name in MIGRATIONS:
            shutil.copy2(REPO / 'server/migrations' / name, runtime / 'server/migrations' / name)
        for name, value in [('schema-migrations.json', MIGRATIONS), ('runtime-games.json', GAMES),
                            ('runtime-protocol.json', {'protocolVersion': 3})]:
            (runtime / name).write_text(json.dumps(value))
        shutil.copy2(shutil.which('node'), runtime / 'node/bin/node')
        checksum = 'b8492284c76a54baf58d61668dd0e41ee0fc98adabf9503d30f05d08f55b4406'
        archive = 'node-v22.23.4-linux-x64.tar.gz'
        (runtime / 'node/LICENSE').write_text('Disposable node fixture\n')
        for name in ('SHASUMS256.txt', 'archive.sha256'):
            (runtime / 'node' / name).write_text(f'{checksum}  {archive}\n')
        metadata = dict(schemaVersion=1, protocolVersion=3, supportedGames=GAMES, schemaMigrations=MIGRATIONS,
                        releaseId=release, applicationVersion='0.1.14', sourceRevision='0' * 40,
                        sourceTreeState='modified', sourceDateEpoch=1, builtWithNode='24.21.0',
                        nodeRange='>=22.22.0 <23', bundledNodeVersion='22.23.4', bundledNodeArchive=archive,
                        bundledNodeSha256=checksum, buildSafety='official Node SHASUMS256 verified; test fixture')
        (bundle / 'payload/release.json').write_text(json.dumps(metadata))
        self.manifest(bundle)
        return bundle

    def run_install(self, *args, bundle=None, extra=None):
        env = dict(os.environ, LGH_INSTALLER_TEST_MODE='I_ACKNOWLEDGE_DISPOSABLE_FAKE_HOST',
                   LGH_TEST_ROOT=str(self.host))
        env.update(extra or {})
        return subprocess.run([str((bundle or self.bundle) / 'Install'), *args], env=env,
                              capture_output=True, text=True, timeout=40)

    def preview(self, bundle=None, extra=None):
        before = fingerprint(self.host)
        result = self.run_install('preview', bundle=bundle, extra=extra)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(fingerprint(self.host), before, 'preview mutated disposable host')
        return json.loads(result.stdout)

    def installed(self):
        result = self.run_install('install', '--yes')
        self.assertEqual(result.returncode, 0, result.stderr)

    def refusal(self, message=None, **kwargs):
        before = fingerprint(self.host)
        result = self.run_install('preview', **kwargs)
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(result.stdout, '')
        if message:
            self.assertIn(message, result.stderr)
        self.assertEqual(fingerprint(self.host), before)

    def test_standard_root_owned_sticky_run_lock_supports_preview_install_and_current(self):
        directory = self.host / 'run/lock'
        directory.mkdir(parents=True)
        directory.chmod(0o1777)
        self.assertEqual(self.preview()['operation'], 'install')
        self.installed()
        self.assertEqual(self.preview()['operation'], 'current')
        self.assertEqual(directory.stat().st_mode & 0o7777, 0o1777, 'do not change the shared Ubuntu lock directory')

    def test_nonsticky_writable_or_linked_lock_directory_is_refused(self):
        directory = self.host / 'run/lock'
        directory.mkdir(parents=True)
        directory.chmod(0o777)
        self.refusal('group/world-writable ancestor')
        directory.rmdir()
        directory.symlink_to(self.host / 'etc', target_is_directory=True)
        self.refusal('linked or non-directory ancestor')

    def test_existing_lock_in_sticky_directory_still_requires_owned_private_regular_file(self):
        directory = self.host / 'run/lock'
        directory.mkdir(parents=True)
        directory.chmod(0o1777)
        lock = directory / 'little-game-hub-installer.lock'
        lock.write_text('little-game-hub-lan-installer-v1\n')
        lock.chmod(0o600)
        os.chown(lock, 65534, -1)
        self.refusal('not root-owned')
        os.chown(lock, 0, -1)
        lock.chmod(0o666)
        self.refusal('permissions are unsafe')

    def test_fresh_preview_json_schema_and_no_writes(self):
        self.assertEqual(self.preview(), dict(operation='install', releaseId='0.1.14-1111111111111111',
                         installedReleaseId=None, bindAddress='192.168.50.10', interfaceName='lan0',
                         allowedSubnet='192.168.50.0/24', gateway='192.168.50.1', port=8443,
                         serverName='Little Game Hub', missingPrerequisites=[]))

    def test_missing_postgres_reported_without_provisioning_or_directory_creation(self):
        p = self.preview(extra={'LGH_TEST_FORCE_MISSING_PREREQUISITES': 'postgresql-server'})
        self.assertEqual(p['missingPrerequisites'], ['postgresql-server'])
        self.assertFalse((self.host / 'prerequisite-actions.log').exists())

    def test_current_and_update_are_readonly(self):
        self.installed()
        p = self.preview()
        self.assertEqual(p['operation'], 'current')
        newer = self.make_bundle('newer', '0.1.14-2222222222222222')
        p = self.preview(bundle=newer)
        self.assertEqual(p['operation'], 'update')
        self.assertEqual(p['installedReleaseId'], '0.1.14-1111111111111111')

    def test_physical_and_public_network_refused(self):
        self.address.write_text(self.address.read_text().replace('192.168.50.10', '203.0.113.10'))
        self.refusal('network auto-detection rejected')

    def test_collision_and_bundle_checksum_refused(self):
        (self.host / 'opt/little-game-hub').mkdir(parents=True)
        self.refusal('fresh install target already exists')
        (self.host / 'opt/little-game-hub').rmdir()
        (self.bundle / 'payload/runtime/server/dist/src/cli.js').write_text('tampered')
        self.refusal('bundle checksum verification failed')

    def test_changed_machine_network_keys_and_removed_install_refused(self):
        self.installed()
        machine = self.host / 'etc/machine-id'
        machine.write_text('2' * 32 + '\n')
        self.refusal('different machine-id')
        machine.write_text('1' * 32 + '\n')
        self.address.write_text(self.address.read_text().replace('192.168.50.10', '192.168.50.11'))
        self.refusal('different host/network/port')
        self.address.write_text(self.address.read_text().replace('192.168.50.11', '192.168.50.10'))
        key = self.host / 'etc/little-game-hub/credential-hash.key'
        key.chmod(0o644)
        self.refusal('permissions are unsafe')
        key.chmod(0o600)
        result = self.run_install('uninstall', '--yes')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.refusal('reinstallation after uninstall')

    def test_same_release_content_collision_and_migration_change_refused(self):
        self.installed()
        (self.bundle / 'payload/runtime/server/dist/src/cli.js').write_text('different')
        self.manifest(self.bundle)
        self.refusal('release identifier collision')
        newer = self.make_bundle('newer', '0.1.14-2222222222222222')
        (newer / 'payload/runtime/server/migrations' / MIGRATIONS[0]).write_text('changed')
        self.manifest(newer)
        self.refusal('changed applied migration', bundle=newer)

    def test_preview_arguments_and_held_lock_refused(self):
        result = self.run_install('preview', '--provision-prerequisites')
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(result.stdout, '')
        self.installed()
        import fcntl
        with (self.host / 'run/lock/little-game-hub-installer.lock').open('r') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            self.refusal('another installer operation is in progress')

    def test_reviewed_context_is_not_a_network_override(self):
        reviewed = self.preview()
        self.address.write_text(self.address.read_text().replace('192.168.50.10', '192.168.50.11'))
        result = self.run_install('install', '--yes', '--reviewed-context', json.dumps(reviewed))
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('reviewed deployment context changed', result.stderr)
        self.assertFalse((self.host / 'opt/little-game-hub').exists())
        self.assertFalse((self.host / 'prerequisite-actions.log').exists())

    def test_reviewed_context_rechecked_after_third_detection(self):
        reviewed = self.preview(extra={'LGH_TEST_FORCE_MISSING_PREREQUISITES': 'postgresql-server'})
        # Existing guarded prerequisite provisioning executes this fake-host
        # policy before deployment's third detection. Change DHCP there, without
        # introducing a production environment/test hook in the helper.
        policy = self.host / 'usr/sbin/policy-rc.d'
        policy.write_text('#!/bin/sh\nif [ "$1" = unrelated-example.service ]; then\n'
                          '  /usr/bin/sed -i s/192.168.50.10/192.168.50.11/ ' + str(self.address) + '\nfi\nexit 0\n')
        policy.chmod(0o755)
        result = self.run_install('install', '--yes', '--reviewed-context', json.dumps(reviewed),
                                  '--provision-prerequisites', '--confirm-prerequisite-provisioning',
                                  'I_ACKNOWLEDGE_UBUNTU_24_04_OFFICIAL_REPOSITORY_PROVISIONING',
                                  extra={'LGH_TEST_FORCE_MISSING_PREREQUISITES': 'postgresql-server'})
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('reviewed deployment context changed', result.stderr)
        self.assertFalse((self.host / 'opt/little-game-hub').exists())

    def test_matching_reviewed_context_installs_and_malformed_refuses(self):
        reviewed = self.preview()
        result = self.run_install('install', '--yes', '--reviewed-context', '{"bindAddress":"192.168.50.10"}')
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse((self.host / 'opt/little-game-hub').exists())
        result = self.run_install('install', '--yes', '--reviewed-context', json.dumps(reviewed))
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_missing_postgres_on_existing_install_remains_reviewable(self):
        self.installed()
        newer = self.make_bundle('newer', '0.1.14-2222222222222222')
        reviewed = self.preview(bundle=newer, extra={'LGH_TEST_FORCE_MISSING_PREREQUISITES': 'postgresql-server'})
        result = self.run_install('update', '--yes', '--reviewed-context', json.dumps(reviewed),
                                  '--provision-prerequisites', '--confirm-prerequisite-provisioning',
                                  'I_ACKNOWLEDGE_UBUNTU_24_04_OFFICIAL_REPOSITORY_PROVISIONING', bundle=newer,
                                  extra={'LGH_TEST_FORCE_MISSING_PREREQUISITES': 'postgresql-server'})
        self.assertEqual(result.returncode, 0, result.stderr)


if __name__ == '__main__':
    unittest.main()
