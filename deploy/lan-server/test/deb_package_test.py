"""Package-builder tests; tiny synthetic payloads are fixtures, not releases."""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import tarfile
import tempfile
import unittest
from unittest import mock
import shutil

ROOT = Path(__file__).resolve().parents[3]
BUILDER = ROOT / 'deploy/lan-server/make-deb.py'


def load_builder():
    spec = importlib.util.spec_from_file_location('deb_builder', BUILDER)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class DebPackageTests(unittest.TestCase):
    def setUp(self):
        self.assertTrue(BUILDER.is_file(), 'Missing native Ubuntu package builder')
        self.module = load_builder()
        assert self.module is not None
        self.temp = tempfile.TemporaryDirectory(prefix='lgh-deb-test-')
        self.addCleanup(self.temp.cleanup)
        self.directory = Path(self.temp.name)
        self.source = self.directory / 'source'
        desktop = self.source / 'deploy/lan-server/desktop'
        desktop.mkdir(parents=True)
        for name, content in [('gui.py', '# test GUI fixture\n'), ('admin', '#!/usr/bin/python3 -I\n# test admin fixture\n'), ('public-status', '#!/usr/bin/python3 -I\n# test public status fixture\n'), ('device-admin', '#!/usr/bin/python3 -I\n# test device admin fixture\n'), ('local-view', '#!/usr/bin/python3 -I\n# test local view fixture\n')]:
            (desktop / name).write_text(content)
        (self.source / 'deploy/lan-server/Install').write_text('#!/bin/bash\n# test lifecycle fixture\n')
        self.bundle = self.directory / 'little-game-hub-lan'
        (self.bundle / 'payload/runtime/node/bin').mkdir(parents=True)
        self.metadata = {
            'schemaVersion': 1, 'applicationVersion': '0.1.14',
            'releaseId': '0.1.14-0123456789abcdef',
            'sourceRevision': 'a' * 40, 'sourceTreeState': 'clean',
            'sourceDateEpoch': 1792800000, 'protocolVersion': 3,
            'supportedGames': ['battleship.naval.v1', 'capture-globe.conquest.v1', 'checkers.american.v1', 'chess.casual.v1'],
            'schemaMigrations': ['001_phase_b.sql', '002_match_lifecycle.sql', '003_operations_readiness.sql', '004_capture_globe.sql', '005_multiplayer_consent.sql', '006_viewer_membership.sql', '007_pairing_requests.sql'],
            'bundledNodeVersion': '22.23.4',
        }
        (self.bundle / 'Install').write_bytes((self.source / 'deploy/lan-server/Install').read_bytes())
        (self.source / 'deploy/lan-server/Host').write_text('#!/bin/bash\n# fixture\n')
        (self.bundle / 'Host').write_text('#!/bin/bash\n# fixture\n')
        mappings = {
            'payload/runtime/desktop/repair-recovery.py': 'deploy/lan-server/repair-recovery.py',
            'payload/runtime/desktop/host.py': 'deploy/lan-server/desktop/host.py',
            'payload/runtime/desktop/little-game-hub-host.desktop': 'deploy/lan-server/desktop/little-game-hub-host.desktop',
            'payload/docs/UBUNTU-HOST.md': 'deploy/lan-server/desktop/README.md',
            'payload/docs/OPERATIONS.md': 'docs/multiplayer/OPERATIONS.md',
            'payload/docs/QUICKSTART.md': 'docs/multiplayer/QUICKSTART.md',
            'payload/THIRD_PARTY_NOTICES.md': 'THIRD_PARTY_NOTICES.md',
        }
        for bundled, original in mappings.items():
            a, b = self.bundle / bundled, self.source / original
            a.parent.mkdir(parents=True, exist_ok=True)
            b.parent.mkdir(parents=True, exist_ok=True)
            a.write_text('fixture source ' + original + '\n')
            b.write_bytes(a.read_bytes())
        runtime = self.bundle / 'payload/runtime'
        names = ['cli.js', 'admin-cli.js', 'pairing-requests-cli.js', 'device-status-cli.js', 'device-status.js', 'operations-cli.js', 'repair-check-cli.js', 'schema.js', 'modules.js']
        for name in names:
            path = runtime / 'server/dist/src' / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text('// fixture source; never executed\n')
        (runtime / 'server/package.json').write_text('{}')
        for name in self.metadata['schemaMigrations']:
            path = runtime / 'server/migrations' / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text('-- fixture migration; never applied\n')
        for name, value in [('schema-migrations.json', self.metadata['schemaMigrations']), ('runtime-games.json', self.metadata['supportedGames']), ('runtime-protocol.json', {'protocolVersion': 3}), ('runtime-dependencies.json', [])]:
            (runtime / name).write_text(json.dumps(value))
        expected_runtime = self.source / 'expected-runtime'
        for path in runtime.rglob('*'):
            if path.is_file() and path.relative_to(runtime).parts[0] not in ('node', 'desktop'):
                out = expected_runtime / path.relative_to(runtime)
                out.parent.mkdir(parents=True, exist_ok=True)
                out.write_bytes(path.read_bytes())
        subprocess.run(['git', 'init', '-q', str(self.source)], check=True)
        subprocess.run(['git', '-C', str(self.source), 'add', '.'], check=True)
        subprocess.run(['git', '-C', str(self.source), '-c', 'user.name=Package test fixture', '-c', 'user.email=fixture@localhost', 'commit', '-qm', 'fixture'], check=True)
        self.metadata['sourceRevision'] = subprocess.check_output(['git', '-C', str(self.source), 'rev-parse', 'HEAD'], text=True).strip()
        (self.bundle / 'payload/release.json').write_text(json.dumps(self.metadata))
        node = self.bundle / 'payload/runtime/node/bin/node'
        node.write_text('explicit unit-test runtime fixture; never executed\n')
        # These unit tests replace only expensive canonical compilation and the
        # independent expected Node digest. Production main has no such knobs.
        pin = mock.patch.object(self.module, 'NODE_EXECUTABLE_SHA256', hashlib.sha256(node.read_bytes()).hexdigest())
        pin.start()
        self.addCleanup(pin.stop)
        assembler = mock.patch.object(self.module, 'assemble_expected_runtime', side_effect=lambda source, dest: shutil.copytree(source / 'expected-runtime', dest))
        assembler.start()
        self.addCleanup(assembler.stop)
        self.rehash()

    def rehash(self):
        paths = sorted(p for p in self.bundle.rglob('*') if p.is_file() and p.name != 'MANIFEST.sha256')
        (self.bundle / 'MANIFEST.sha256').write_text(''.join(f'{hashlib.sha256(p.read_bytes()).hexdigest()}  {p.relative_to(self.bundle)}\n' for p in paths))

    def archive(self, name='bundle.tar.gz'):
        path = self.directory / name
        with tarfile.open(path, 'w:gz') as out:
            out.add(self.bundle, arcname='little-game-hub-lan')
        return path

    def test_rehashed_non_install_source_mismatch_is_rejected(self):
        (self.bundle / 'Host').write_text('different but self-consistent Host')
        self.rehash()
        with self.assertRaises(self.module.PackageError):
            self.module.validate_bundle(self.bundle, self.source)

    def test_rehashed_repair_recovery_helper_must_match_source(self):
        helper = self.bundle / 'payload/runtime/desktop/repair-recovery.py'
        helper.write_text('# altered recovery helper despite self-consistent archive\n')
        self.rehash()
        with self.assertRaisesRegex(self.module.PackageError, 'bundled first-party file differs from source: payload/runtime/desktop/repair-recovery.py'):
            self.module.validate_bundle(self.bundle, self.source)

    def test_forged_source_revision_is_rejected(self):
        self.metadata['sourceRevision'] = 'deadbeef' * 5
        (self.bundle / 'payload/release.json').write_text(json.dumps(self.metadata))
        self.rehash()
        with self.assertRaises(self.module.PackageError):
            self.module.validate_bundle(self.bundle, self.source)

    def test_missing_application_and_migration_inventory_is_rejected(self):
        # The original minimal fixture intentionally demonstrates the missing admission check.
        for relative in ['payload/runtime/server/dist/src/cli.js', 'payload/runtime/server/migrations/006_viewer_membership.sql']:
            path = self.bundle / relative
            if path.exists():
                path.unlink()
        self.rehash()
        with self.assertRaises(self.module.PackageError):
            self.module.validate_bundle(self.bundle, self.source)

    def test_missing_repair_validator_is_rejected_even_if_reassembly_omits_it(self):
        relative = Path('server/dist/src/repair-check-cli.js')
        (self.bundle / 'payload/runtime' / relative).unlink()
        (self.source / 'expected-runtime' / relative).unlink()
        subprocess.run(['git', '-C', str(self.source), 'add', '-u', '--', 'expected-runtime'], check=True)
        subprocess.run(['git', '-C', str(self.source), '-c', 'user.name=Package test fixture',
                        '-c', 'user.email=fixture@localhost', 'commit', '-qm', 'fixture missing repair validator'], check=True)
        self.metadata['sourceRevision'] = subprocess.check_output(
            ['git', '-C', str(self.source), 'rev-parse', 'HEAD'], text=True).strip()
        (self.bundle / 'payload/release.json').write_text(json.dumps(self.metadata))
        self.rehash()
        with self.assertRaisesRegex(self.module.PackageError,
                                    'required runtime payload is missing: server/dist/src/repair-check-cli.js'):
            self.module.validate_bundle(self.bundle, self.source)

    def test_missing_device_reader_and_backend_are_rejected(self):
        for filename in ('device-status-cli.js', 'device-status.js'):
            relative = Path('server/dist/src') / filename
            target = self.bundle / 'payload/runtime' / relative
            contents = target.read_bytes()
            target.unlink()
            self.rehash()
            with self.subTest(filename=filename), self.assertRaisesRegex(
                    self.module.PackageError, 'required runtime payload is missing: ' + str(relative)):
                self.module.validate_bundle(self.bundle, self.source)
            target.write_bytes(contents)
            self.rehash()

    def test_text_node_executable_is_rejected(self):
        (self.bundle / 'payload/runtime/node/bin/node').write_text('not an official ELF runtime')
        self.rehash()
        with self.assertRaises(self.module.PackageError):
            self.module.validate_bundle(self.bundle, self.source)

    def test_rehashed_compiled_application_mismatch_is_rejected(self):
        (self.bundle / 'payload/runtime/server/dist/src/cli.js').write_text('// inconsistent compilation')
        self.rehash()
        with self.assertRaisesRegex(self.module.PackageError, 'canonical source reassembly'):
            self.module.validate_bundle(self.bundle, self.source)

    def test_false_clean_tree_claim_is_rejected(self):
        (self.source / 'deploy/lan-server/Host').write_text('changed local source')
        with self.assertRaisesRegex(self.module.PackageError, 'source revision/tree state'):
            self.module.validate_bundle(self.bundle, self.source)

    def test_production_node_pin_rejects_fixture_even_with_matching_manifest(self):
        production = load_builder()
        assert production is not None
        with self.assertRaisesRegex(production.PackageError, 'official Linux amd64'):
            production.validate_bundle(self.bundle, self.source)

    def test_valid_bundle_manifest_and_source_lifecycle(self):
        result = self.module.validate_bundle(self.bundle, self.source)
        self.assertEqual(result['protocolVersion'], 3)

    def test_modified_payload_is_rejected(self):
        (self.bundle / 'Host').write_text('tampered')
        with self.assertRaises(self.module.PackageError):
            self.module.validate_bundle(self.bundle, self.source)

    def test_unenumerated_payload_is_rejected(self):
        (self.bundle / 'unlisted').write_text('not covered')
        with self.assertRaises(self.module.PackageError):
            self.module.validate_bundle(self.bundle, self.source)

    def test_old_lifecycle_cannot_be_relabelled_current(self):
        (self.bundle / 'Install').write_text('older installer')
        self.rehash()
        with self.assertRaises(self.module.PackageError):
            self.module.validate_bundle(self.bundle, self.source)

    def test_old_protocol_and_runtime_are_rejected(self):
        for field, value in [('protocolVersion', 2), ('bundledNodeVersion', '22.23.3')]:
            original = self.metadata[field]
            self.metadata[field] = value
            (self.bundle / 'payload/release.json').write_text(json.dumps(self.metadata))
            self.rehash()
            with self.assertRaises(self.module.PackageError):
                self.module.validate_bundle(self.bundle, self.source)
            self.metadata[field] = original

    def test_archive_traversal_and_symlinks_are_rejected(self):
        for name, kind, link in [('../escape', tarfile.REGTYPE, ''), ('little-game-hub-lan/link', tarfile.SYMTYPE, '/etc/passwd'), ('little-game-hub-lan/hard', tarfile.LNKTYPE, 'little-game-hub-lan/Install')]:
            archive = self.directory / 'unsafe.tar.gz'
            with tarfile.open(archive, 'w:gz') as out:
                info = tarfile.TarInfo(name)
                info.type = kind
                info.linkname = link
                out.addfile(info)
            with self.assertRaises(self.module.PackageError):
                self.module.extract_bundle(archive, self.directory / 'extracted')

    def test_duplicate_archive_members_are_rejected(self):
        archive = self.directory / 'duplicate.tar.gz'
        with tarfile.open(archive, 'w:gz') as out:
            for _ in range(2):
                out.addfile(tarfile.TarInfo('little-game-hub-lan/duplicate'))
        with self.assertRaises(self.module.PackageError):
            self.module.extract_bundle(archive, self.directory / 'duplicate-out')

    def test_graphical_entry_has_its_own_id_so_old_user_terminal_shortcut_cannot_shadow_it(self):
        deb = self.module.build_package(self.bundle, self.source, self.directory / 'unique-launcher-output')
        extracted = self.directory / 'unique-launcher-root'
        subprocess.run(['dpkg-deb', '-x', str(deb), str(extracted)], check=True)
        launcher = extracted / 'usr/share/applications/com.fantasticsquirrel.LittleGameHubHost.desktop'
        self.assertTrue(launcher.is_file(), 'the new graphical entry must not reuse the shadowed legacy desktop id')
        self.assertIn('Name=Little Game Hub Host Setup', launcher.read_text())
        self.assertFalse((extracted / 'usr/share/applications/little-game-hub-host.desktop').exists())

    def test_package_contents_and_nonmutating_maintainer_contract(self):
        output = self.directory / 'output'
        deb = self.module.build_package(self.bundle, self.source, output)
        self.assertTrue(deb.is_file())
        fields = subprocess.check_output(['dpkg-deb', '-f', str(deb)], text=True)
        self.assertIn('Package: little-game-hub-host', fields)
        self.assertIn('Architecture: amd64', fields)
        self.assertIn('python3-gi', fields)
        self.assertIn('python3-gi-cairo', fields)
        self.assertIn('python3-qrcode (>= 7.4.2)', fields)
        self.assertIn('gir1.2-gtk-3.0', fields)
        self.assertIn('pkexec', fields)
        self.assertNotIn('postgresql-16', fields, 'Installing the UI package must not create a global PostgreSQL cluster')
        extracted = self.directory / 'package-root'
        subprocess.run(['dpkg-deb', '-x', str(deb), str(extracted)], check=True)
        control = self.directory / 'control'
        subprocess.run(['dpkg-deb', '-e', str(deb), str(control)], check=True)
        self.assertFalse((control / 'postinst').exists(), 'App installation must not silently deploy a server')
        for name in ['preinst', 'prerm', 'postrm']:
            if (control / name).exists():
                text = (control / name).read_text()
                self.assertNotIn('rm -rf', text)
                self.assertNotIn('systemctl', text)
                self.assertNotIn('uninstall', text)
        base = extracted / 'usr/lib/little-game-hub-host'
        self.assertEqual((base / 'bundle/Install').read_bytes(), (self.bundle / 'Install').read_bytes())
        self.assertTrue((base / 'gui.py').is_file())
        self.assertEqual((base / 'admin').stat().st_mode & 0o777, 0o755)
        self.assertEqual((base / 'public-status').stat().st_mode & 0o777, 0o755)
        self.assertEqual((base / 'public-status').read_bytes(), (self.source / 'deploy/lan-server/desktop/public-status').read_bytes())
        provenance = json.loads((base / 'package-provenance.json').read_text())
        self.assertEqual(provenance['publicStatusSha256'], hashlib.sha256((base / 'public-status').read_bytes()).hexdigest())
        self.assertEqual((base / 'device-admin').stat().st_mode & 0o777, 0o755)
        self.assertEqual((base / 'device-admin').read_bytes(), (self.source / 'deploy/lan-server/desktop/device-admin').read_bytes())
        self.assertEqual(provenance['deviceAdminSha256'], hashlib.sha256((base / 'device-admin').read_bytes()).hexdigest())
        self.assertEqual((base / 'local-view').stat().st_mode & 0o777, 0o755)
        self.assertEqual((base / 'local-view').read_bytes(), (self.source / 'deploy/lan-server/desktop/local-view').read_bytes())
        self.assertEqual(provenance['localViewSha256'], hashlib.sha256((base / 'local-view').read_bytes()).hexdigest())
        launcher = (extracted / 'usr/bin/little-game-hub-host').read_text()
        self.assertIn('/usr/bin/python3 -I', launcher)
        desktop = (extracted / 'usr/share/applications/com.fantasticsquirrel.LittleGameHubHost.desktop').read_text()
        self.assertIn('Terminal=false', desktop)
        self.assertIn('Exec=/usr/bin/little-game-hub-host', desktop)
        policy = (extracted / 'usr/share/polkit-1/actions/com.fantasticsquirrel.little-game-hub-host.policy').read_text()
        self.assertIn('<allow_active>auth_admin</allow_active>', policy)
        self.assertIn('<allow_inactive>no</allow_inactive>', policy)
        actions = {action.get('id'): action for action in self.module.ET.fromstring(policy).findall('action')}
        base_id = 'com.fantasticsquirrel.little-game-hub-host.'
        self.assertEqual(actions[base_id + 'manage'].findtext('defaults/allow_active'), 'auth_admin')
        self.assertEqual(actions[base_id + 'devices'].findtext('defaults/allow_active'), 'auth_admin_keep')
        self.assertEqual(actions[base_id + 'local-view'].findtext('defaults/allow_active'), 'yes')
        self.assertEqual(actions[base_id + 'local-view'].findtext('defaults/allow_any'), 'no')
        self.assertEqual(actions[base_id + 'local-view'].findtext('defaults/allow_inactive'), 'no')
        self.assertEqual(policy.count('auth_admin_keep'), 1)
        self.assertIn('/usr/lib/little-game-hub-host/admin', policy)
        self.assertFalse((extracted / 'etc').exists())
        self.assertFalse((extracted / 'var').exists())
        self.assertFalse((extracted / 'opt').exists())
        records = subprocess.check_output(['dpkg-deb', '-c', str(deb)], text=True)
        self.assertTrue(all('root/root' in line for line in records.splitlines()))
        checksum = Path(str(deb) + '.sha256').read_text()
        self.assertEqual(checksum.split()[0], hashlib.sha256(deb.read_bytes()).hexdigest())

    def test_package_version_is_valid_and_deterministic(self):
        first = self.module.package_version(self.metadata)
        self.assertEqual(first, self.module.package_version(dict(self.metadata)))
        subprocess.run(['dpkg', '--validate-version', first], check=True)
        bad = dict(self.metadata, applicationVersion='0.1.14\nInjected: yes')
        with self.assertRaises(self.module.PackageError):
            self.module.package_version(bad)

    @unittest.skipUnless(os.geteuid() == 0, 'root rejection applies to root runner')
    def test_cli_refuses_root_builder(self):
        result = subprocess.run(['/usr/bin/python3', str(BUILDER), str(self.archive()), str(self.directory / 'root-out')], capture_output=True, text=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('unprivileged', result.stderr)
        self.assertFalse((self.directory / 'root-out').exists())


if __name__ == '__main__':
    unittest.main()
