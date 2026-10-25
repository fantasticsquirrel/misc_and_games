"""Unprivileged, disposable evidence-classifier tests; no real host actions."""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

SPEC = importlib.util.spec_from_file_location('repair_recovery', Path(__file__).resolve().parents[1] / 'repair-recovery.py')
recovery = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(recovery)


def sha(data):
    return hashlib.sha256(data).hexdigest()


class FailedRepairEvidence(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='lgh-journal-test-')
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.backups = self.root / 'backups'
        self.backups.mkdir(mode=0o710)
        self.name = 'repair-20261025T212743Z.AbCd1234'
        self.directory = self.backups / self.name
        self.directory.mkdir(mode=0o700)
        self.snapshot = self.directory / 'snapshot'
        self.snapshot.mkdir(mode=0o700)
        self.archive = self.snapshot / 'recovery.tar'
        self.archive.write_bytes(b'disposable opaque snapshot fixture; never extracted')
        self.archive.chmod(0o400)
        self.launcher = self.snapshot / 'management-launcher'
        self.launcher.write_bytes(b'disposable pinned launcher fixture')
        self.launcher.chmod(0o400)
        self.link = self.snapshot / 'current-link'
        self.link.symlink_to('releases/' + recovery.LEGACY_RELEASE)
        self.snapshot.chmod(0o500)
        self.state = self.root / 'installer-state.json'
        self.journal = self.directory / 'journal.json'
        self.value = dict(schemaVersion=1, kind='legacy-partial-repair', phase='failed-stopped',
                          hostFingerprint='a'*64, inputFingerprint='b'*64, identityFingerprint='c'*64,
                          oldRelease=recovery.LEGACY_RELEASE, newRelease=recovery.FAILED_RELEASE,
                          expectedStateSha256='', expectedStateInode='', snapshotSha256=sha(self.archive.read_bytes()),
                          originalState='absent', binding=recovery.BINDING)
        self.write()
        self.patcher = patch.object(recovery, 'LEGACY_LAUNCHER_SHA', sha(self.launcher.read_bytes()))
        self.patcher.start()
        self.addCleanup(self.patcher.stop)
        self.addCleanup(lambda: self.snapshot.chmod(0o700) if self.snapshot.exists() and not self.snapshot.is_symlink() else None)

    def write(self):
        self.journal.write_text(json.dumps(self.value))
        self.journal.chmod(0o600)

    def inspect(self, **kw):
        return recovery.inspect_journal(self.backups, self.name, 'a'*64, 'c'*64,
                                        state_file=self.state, owner=os.getuid(), **kw)

    def refused(self):
        with self.assertRaises((recovery.Refusal, OSError, ValueError)):
            self.inspect()

    def test_exact_failed_test4_evidence_read_only_and_hash_bound(self):
        before = {p: (p.lstat(), p.read_bytes()) for p in (self.archive, self.launcher, self.journal)}
        result = self.inspect()
        self.assertEqual(result, dict(directory=self.name, journalSha256=sha(self.journal.read_bytes()),
                                     snapshotSha256=self.value['snapshotSha256'], priorInputFingerprint='b'*64))
        for p, (metadata, content) in before.items():
            self.assertEqual(p.read_bytes(), content)
            self.assertEqual(p.stat().st_mtime_ns, metadata.st_mtime_ns)
            self.assertEqual(p.stat().st_mode, metadata.st_mode)
        self.assertFalse(self.state.exists())

    def test_every_other_phase_is_refused(self):
        for phase in ['starting-application', 'stopping-services', 'snapshot-verified', 'complete', 'publishing-state', '', None]:
            with self.subTest(phase=phase):
                self.value['phase'] = phase
                self.write()
                self.refused()

    def test_wrong_predecessor_and_binding_are_refused(self):
        for key, value in [('newRelease', '0.1.14-1111111111111111'), ('oldRelease', '0.1.14-1111111111111111'),
                           ('kind', 'other'), ('originalState', 'present'), ('binding', 'other'),
                           ('schemaVersion', True), ('schemaVersion', 2), ('schemaVersion', 1.0)]:
            with self.subTest(key=key, value=value):
                original = self.value[key]
                self.value[key] = value
                self.write()
                self.refused()
                self.value[key] = original

    def test_published_or_partly_published_state_markers_refuse(self):
        for key in ['expectedStateSha256', 'expectedStateInode']:
            self.value[key] = 'x'
            self.write()
            self.refused()
            self.value[key] = ''

    def test_current_state_file_or_dangling_symlink_refuses(self):
        self.state.write_text('{}')
        self.refused()
        self.state.unlink()
        self.state.symlink_to(self.root / 'absent')
        self.refused()

    def test_changed_host_or_identity_refuses(self):
        for key in ['hostFingerprint', 'identityFingerprint']:
            old = self.value[key]
            self.value[key] = 'd'*64
            self.write()
            self.refused()
            self.value[key] = old

    def test_invalid_fingerprints_refuse(self):
        for key in ['hostFingerprint', 'identityFingerprint', 'inputFingerprint', 'snapshotSha256']:
            old = self.value[key]
            for bad in ['A'*64, 'x', '', None, 123]:
                with self.subTest(key=key, bad=bad):
                    self.value[key] = bad
                    self.write()
                    self.refused()
            self.value[key] = old

    def test_extra_missing_duplicate_fields_and_constants_refuse(self):
        self.value['extra'] = 1
        self.write(); self.refused()
        del self.value['extra']; del self.value['binding']
        self.write(); self.refused()
        self.journal.write_text('{"phase":"complete","phase":"failed-stopped"}')
        self.refused()
        self.journal.write_text('{"x":NaN}')
        self.refused()

    def test_archive_or_launcher_byte_tampering_refuses(self):
        for path in [self.archive, self.launcher]:
            before = path.read_bytes()
            path.chmod(0o600); path.write_bytes(before+b' changed'); path.chmod(0o400)
            self.refused()
            path.chmod(0o600); path.write_bytes(before); path.chmod(0o400)

    def test_files_writable_linked_or_special_refuse(self):
        self.journal.chmod(0o644); self.refused(); self.journal.chmod(0o600)
        os.link(self.journal, self.directory/'other-link'); self.refused()
        (self.directory/'other-link').unlink()
        original=self.journal.read_bytes(); self.journal.unlink()
        outside=self.root/'outside'; outside.write_bytes(original); outside.chmod(0o600)
        self.journal.symlink_to(outside); self.refused(); self.journal.unlink()
        os.mkfifo(self.journal, 0o600); self.refused()

    def test_snapshot_directory_or_metadata_drift_refuses(self):
        self.snapshot.chmod(0o700); self.refused(); self.snapshot.chmod(0o500)
        self.directory.chmod(0o755); self.refused(); self.directory.chmod(0o700)
        self.backups.chmod(0o777); self.refused(); self.backups.chmod(0o710)
        with patch('os.fstat', wraps=os.fstat) as fs:
            self.inspect()
            self.assertGreater(fs.call_count, 3)

    def test_snapshot_current_link_must_be_exact_relative_legacy_link(self):
        self.snapshot.chmod(0o700)
        self.link.unlink(); self.link.symlink_to('/opt/little-game-hub/releases/'+recovery.LEGACY_RELEASE)
        self.snapshot.chmod(0o500); self.refused()
        self.snapshot.chmod(0o700); self.link.unlink(); self.link.write_text('not link')
        self.snapshot.chmod(0o500); self.refused()

    def test_bad_names_traversal_and_oversized_json_refuse(self):
        for name in ['../'+self.name, self.name+'/snapshot', '/tmp/repair-x', 'repair-x', self.name+'\n']:
            with self.assertRaises(recovery.Refusal):
                recovery.inspect_journal(self.backups, name, 'a'*64, 'c'*64, state_file=self.state, owner=os.getuid())
        self.journal.write_text(' '*17000)
        self.refused()

    def test_cli_does_not_expose_test_path_or_owner_override(self):
        with patch('os.geteuid', return_value=0):
            with self.assertRaises(recovery.Refusal):
                recovery.main(['--root', str(self.root), 'x', 'y'])
        with patch('os.geteuid', return_value=12345):
            with self.assertRaises(recovery.Refusal):
                recovery.main([self.name, 'a'*64, 'c'*64])


if __name__ == '__main__':
    unittest.main()
