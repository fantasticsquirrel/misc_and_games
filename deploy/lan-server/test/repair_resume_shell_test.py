"""Extracted production resume-journal control flow, without privileged actions.
Only root UID stat observations, offline probe and Python helper call are seams;
actual file hashes, permissions, JSON checks, traversal and source functions run.
"""
import hashlib
import json
import os
from pathlib import Path
import shlex
import subprocess
import tempfile
import unittest

SOURCE = Path(__file__).resolve().parents[1] / 'Install'


def function(name):
    text = SOURCE.read_text()
    start = text.index(name + '() {')
    return text[start:text.index('\n}\n', start) + 3]


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


class ResumeJournalFlow(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='lgh-resume-flow-')
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.backups = self.root / 'backups'
        self.backups.mkdir(mode=0o710)
        self.old = self.add('repair-20261025T212743Z.Old00001', dict(
            schemaVersion=1, kind='legacy-partial-repair', phase='failed-stopped',
            oldRelease='0.1.14-ae087c077ef8d0b8', newRelease='0.1.14-e809784124688e52',
            hostFingerprint='a'*64, identityFingerprint='c'*64))

    def add(self, name, value):
        directory = self.backups / name
        directory.mkdir(mode=0o700)
        path = directory / 'journal.json'
        path.write_text(json.dumps(value))
        path.chmod(0o600)
        return path

    def successor(self, **overrides):
        value = dict(schemaVersion=1, kind='legacy-partial-repair', phase='complete',
                     oldRelease='0.1.14-ae087c077ef8d0b8', newRelease='0.1.14-5555555555555555',
                     hostFingerprint='a'*64, identityFingerprint='c'*64,
                     resumedJournalSha256=digest(self.old), expectedStateSha256='d'*64,
                     snapshotSha256='e'*64)
        value.update(overrides)
        return self.add('repair-20261025T220000Z.New00002', value)

    def shell(self, body, overrides=None, extra_names=()):
        values = dict(BACKUP_ROOT=self.backups, REPAIR_JOURNAL='', REPAIR_RESUME_SHA='',
                      REPAIR_RESUME_JOURNAL='', REPAIR_APP_STATE='inactive', REPAIR_DB_STATE='inactive',
                      PAYLOAD_DIR=self.root / 'incoming', HOST_ID_SHA256='a'*64,
                      REPAIR_IDENTITIES='c'*64, OFFLINE_STATUS='0', CLASSIFIER_STATUS='0',
                      CLASSIFIER_RESULT=json.dumps({'journalSha256': digest(self.old)}),
                      CALLS=self.root / 'calls')
        values.update(overrides or {})
        source = "set -Eeuo pipefail\nIFS=$'\\n\\t'\n"
        source += ''.join(k+'='+shlex.quote(str(v))+'\n' for k,v in values.items())
        source += 'die() { printf "%s\\n" "$*" >&2; exit 1; }\n'
        source += 'file_sha() { sha256sum -- "$1" | awk \'{print $1}\'; }\n'
        # UID-only seam. Files/links/hardlinks/modes/hashes are real temporary objects.
        source += 'stat() { if [[ $1 == -c && $2 == %u ]]; then printf "0\\n"; else command stat "$@"; fi; }\n'
        source += 'repair_prove_offline() { printf "offline\\n" >>"$CALLS"; return "$OFFLINE_STATUS"; }\n'
        source += 'python3() { printf "classifier\\n" >>"$CALLS"; printf "%s\\n" "$CLASSIFIER_RESULT"; return "$CLASSIFIER_STATUS"; }\n'
        source += '\n'.join(function(n) for n in ('mode_private', 'repair_regular', 'repair_journal_superseded',
                                                    'assert_no_incomplete_repair', 'repair_prepare_resume', *extra_names))
        return subprocess.run(['bash', '-c', source+'\n'+body], capture_output=True, text=True, timeout=15)

    def refused(self, result):
        self.assertNotEqual(result.returncode, 0, result.stdout)

    def test_failed_source_alone_rejected_outside_resume(self):
        r = self.shell('assert_no_incomplete_repair')
        self.refused(r)
        self.assertIn('incomplete repair journal', r.stderr)

    def test_prepare_validates_before_exact_source_skip(self):
        before=self.old.read_bytes()
        r=self.shell('repair_prepare_resume; assert_no_incomplete_repair; printf "%s\\n" "$REPAIR_RESUME_JOURNAL" "$REPAIR_RESUME_SHA"')
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(r.stdout.splitlines(), [str(self.old), digest(self.old)])
        self.assertEqual((self.root/'calls').read_text().splitlines(), ['offline', 'classifier'])
        self.assertEqual(self.old.read_bytes(), before)

    def test_classifier_or_offline_failure_never_authorizes_skip(self):
        for variable in ('OFFLINE_STATUS', 'CLASSIFIER_STATUS'):
            with self.subTest(variable=variable):
                r=self.shell('repair_prepare_resume; assert_no_incomplete_repair', {variable:'1'})
                self.refused(r)

    def test_services_must_both_be_inactive(self):
        for variable in ('REPAIR_APP_STATE', 'REPAIR_DB_STATE'):
            for state in ('active', 'failed', 'activating'):
                with self.subTest(variable=variable, state=state):
                    r=self.shell('repair_prepare_resume', {variable:state})
                    self.refused(r)
                    self.assertIn('both services stopped', r.stderr)

    def test_source_modification_after_validation_refuses(self):
        r=self.shell('repair_prepare_resume; printf " " >>"$REPAIR_RESUME_JOURNAL"; assert_no_incomplete_repair')
        self.refused(r)
        self.assertIn('incomplete repair journal', r.stderr)

    def test_other_path_same_digest_not_broadly_skipped(self):
        original=json.loads(self.old.read_text())
        self.add('repair-20261025T220000Z.Other003', original)
        r=self.shell('assert_no_incomplete_repair', {'REPAIR_RESUME_JOURNAL':self.old,'REPAIR_RESUME_SHA':digest(self.old)})
        self.refused(r)

    def test_multiple_incomplete_journals_refuse(self):
        self.add('repair-20261025T220000Z.Other003', json.loads(self.old.read_text()))
        r=self.shell('repair_prepare_resume')
        self.refused(r)
        self.assertIn('multiple incomplete', r.stderr)

    def test_complete_bound_successor_permits_normal_scan_without_resume(self):
        self.successor()
        before=self.old.read_bytes()
        r=self.shell('assert_no_incomplete_repair; repair_prepare_resume; [[ -z $REPAIR_RESUME_SHA && -z $REPAIR_RESUME_JOURNAL ]]')
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertFalse((self.root/'calls').exists())
        self.assertEqual(self.old.read_bytes(), before)

    def test_wrong_successor_binding_refuses(self):
        for key, value in [('resumedJournalSha256','f'*64), ('hostFingerprint','f'*64),
                           ('identityFingerprint','f'*64), ('oldRelease','0.1.14-1111111111111111'),
                           ('expectedStateSha256',''), ('snapshotSha256',''), ('phase','failed-stopped')]:
            with self.subTest(key=key):
                successor=self.successor(**{key:value})
                self.refused(self.shell('assert_no_incomplete_repair'))
                successor.unlink(); successor.parent.rmdir()

    def test_original_changed_after_completed_successor_refuses(self):
        self.successor()
        self.old.write_text(self.old.read_text()+' ')
        self.refused(self.shell('assert_no_incomplete_repair'))

    def test_another_unresolved_failure_is_not_hidden_by_completed_successor(self):
        self.successor()
        self.add('repair-20261025T230000Z.Other003', dict(schemaVersion=1,kind='legacy-partial-repair',phase='starting-application'))
        self.refused(self.shell('assert_no_incomplete_repair'))

    def test_permissions_and_symlink_journals_still_refuse(self):
        self.old.chmod(0o644)
        self.refused(self.shell('assert_no_incomplete_repair'))
        self.old.chmod(0o600)
        outside=self.root/'outside'; outside.write_bytes(self.old.read_bytes()); outside.chmod(0o600)
        self.old.unlink(); self.old.symlink_to(outside)
        self.refused(self.shell('assert_no_incomplete_repair'))

    def test_fingerprint_binds_resume_path_and_digest(self):
        values={name:'constant' for name in ('LEGACY_MANIFEST_SHA','APP_UID','DB_UID','APP_GID','PG_BIN',
            'INTERFACE_NAME','BIND_ADDRESS','ALLOWED_SUBNET','GATEWAY','LAN_PORT','SERVER_NAME','REPAIR_PIN',
            'APP_UNIT','DB_UNIT','SYSUSERS_FILE','INSTALLED_LAUNCHER','CURRENT_LINK','PGDATA','APP_ROOT',
            'RELEASES_DIR','DATA_ROOT','CONFIG_DIR')}
        body='stat() { printf "fixed metadata\\n"; }; file_sha() { printf "fixed hash\\n"; }; repair_input_fingerprint'
        baseline=self.shell(body,values,('repair_input_fingerprint',))
        self.assertEqual(baseline.returncode,0,baseline.stderr)
        path_changed=self.shell(body,dict(values,REPAIR_RESUME_JOURNAL=str(self.old)),('repair_input_fingerprint',))
        digest_changed=self.shell(body,dict(values,REPAIR_RESUME_SHA='b'*64),('repair_input_fingerprint',))
        self.assertEqual(path_changed.returncode,0,path_changed.stderr)
        self.assertEqual(digest_changed.returncode,0,digest_changed.stderr)
        self.assertEqual(len({baseline.stdout,path_changed.stdout,digest_changed.stdout}),3)


if __name__ == '__main__':
    unittest.main()
