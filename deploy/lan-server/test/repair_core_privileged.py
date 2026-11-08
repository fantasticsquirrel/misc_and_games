"""Explicit privileged DISPOSABLE production-function harness (not host proof).
Requires --legacy-bundle from the independently pinned .deb and --repair-install
from the independently pinned six-migration repair commit; never executes legacy JS.
Historical successful repairs and current seven-migration refusals are separate.
External seams: distro, network, NSS, systemctl, PostgreSQL, incoming Node checker.
Actual production guards, pinned tree, filesystem, snapshot/journal, and transaction
run with TEST_MODE=0. No real systemctl, account, data or listener actions occur.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

SOURCE = Path(__file__).resolve().parents[1] / 'Install'
ACK = 'I_ACKNOWLEDGE_REPAIR_ON_ORIGINAL_HOST_PRESERVING_EXISTING_DATA_AND_IDENTITIES'
LEGACY = Path(os.environ.get('LGH_TEST_LEGACY_BUNDLE', '/must-supply-explicit-legacy-bundle'))
REPAIR_SOURCE = Path(os.environ.get('LGH_TEST_REPAIR_INSTALL', '/must-supply-reviewed-repair-Install'))
REPAIR_SOURCE_SHA256 = '95b5e5c8f5f2016d93fbe28e4e71349cc61d093d3a1283ca71915f54505d3ee1'
# Reviewed six-migration repair: commit 42ed14c2e89e509706c8ba4313538c65ddc8b42f.
PRIVILEGED_TMPDIR = os.environ.get('LGH_TEST_PRIVILEGED_TMPDIR', tempfile.gettempdir())


def sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


class RepairTransactionFixture:
    def install_source(self):
        self.assertEqual(sha(REPAIR_SOURCE), REPAIR_SOURCE_SHA256,
                         'historical repair Install must match the reviewed commit')
        return REPAIR_SOURCE

    def configure_incoming(self, release):
        pass

    def setUp(self):
        self.assertEqual(os.geteuid(), 0, 'explicit privileged fixture runner only')
        self.temp = tempfile.TemporaryDirectory(prefix='lgh-repair-core-', dir=PRIVILEGED_TMPDIR)
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.old = self.root / 'opt/little-game-hub/releases/0.1.14-ae087c077ef8d0b8'
        self.old.mkdir(parents=True)
        shutil.copytree(LEGACY / 'payload/runtime', self.old, dirs_exist_ok=True)
        shutil.copytree(LEGACY / 'payload/docs', self.old / 'docs')
        shutil.copy2(LEGACY / 'payload/release.json', self.old / 'release.json')
        records = ''.join(f'{sha(p)}  {p.relative_to(self.old)}\n' for p in sorted(self.old.rglob('*'), key=str) if p.is_file())
        (self.old / '.release-manifest.sha256').write_text(records)
        self.assertEqual(sha(self.old / '.release-manifest.sha256'), 'f5b93e6316870fecca10a16a44c27c26e32cedb92b023a13bbf59900804b87e3')
        (self.old.parent.parent / 'current').symlink_to('releases/' + self.old.name)
        self.incoming = self.root / 'incoming'
        shutil.copytree(LEGACY, self.incoming)
        install_source = self.install_source()
        shutil.copy2(install_source, self.incoming / 'Install')
        (self.incoming / 'payload/runtime/desktop').mkdir(exist_ok=True)
        shutil.copy2(SOURCE.parent / 'repair-recovery.py', self.incoming / 'payload/runtime/desktop/repair-recovery.py')
        release = json.loads((self.incoming / 'payload/release.json').read_text())
        release['releaseId'] = '0.1.14-0123456789abcdef'
        release['sourceRevision'] = '42ed14c2e89e509706c8ba4313538c65ddc8b42f'
        self.configure_incoming(release)
        (self.incoming / 'payload/release.json').write_text(json.dumps(release))
        # Deliberate incoming-validator subprocess seam, not a schema/TLS/DB proof.
        cli = self.incoming / 'payload/runtime/server/dist/src/repair-check-cli.js'
        cli.write_text("import fs from 'node:fs';const config=JSON.parse(fs.readFileSync(process.argv[4]));console.log(JSON.stringify({mode:process.argv[2],config,certificatePin:'sha256/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',databaseReady:process.argv[2]==='ready'?true:null}));\n")
        (self.incoming / 'payload/runtime/node/bin/node').chmod(0o755)
        (self.old / 'node/bin/node').chmod(0o755)
        self.rehash_bundle()
        for path in ['etc/little-game-hub', 'var/lib/little-game-hub', 'var/backups/little-game-hub', 'etc/systemd/system', 'etc/sysusers.d', 'usr/local/sbin']:
            (self.root / path).mkdir(parents=True, exist_ok=True)
        (self.root / 'etc/machine-id').write_text('1234567890abcdef1234567890abcdef\n')
        self.config_dir = self.root / 'etc/little-game-hub'
        self.data = self.root / 'var/lib/little-game-hub'
        self.backups = self.root / 'var/backups/little-game-hub'
        for path in [self.old, self.old.parent.parent, self.config_dir, self.data, self.backups]:
            (path / '.installer-owner').write_text('little-game-hub-lan-installer-v1\n')
        for path in [self.config_dir, self.data, self.backups]:
            path.chmod(0o710)
        (self.backups / 'prior-backup').write_text('must retain\n')
        self.pg = self.data / 'postgresql'
        self.pg.mkdir(mode=0o700)
        for name, value in {'PG_VERSION':'16\n', 'postgresql.conf':"max_connections = 100\nshared_buffers = 128MB\n", 'postgresql.auto.conf':'# none\n', 'pg_ident.conf':'# none\n', 'pg_hba.conf':'local little_game_hub little-game-hub peer\nlocal all little-game-hub-db peer\nlocal all all reject\nhost all all 0.0.0.0/0 reject\nhost all all ::0/0 reject\n', 'rows-sessions-receipts':'populated predecessor sentinel, not a real DB\n'}.items():
            (self.pg / name).write_text(value)
            (self.pg / name).chmod(0o600)
        (self.pg / 'pg_tblspc').mkdir(mode=0o700)
        for name in ['server.crt', 'server.key', 'credential-hash.key']:
            (self.config_dir / name).write_bytes(b'x' * 32)
            (self.config_dir / name).chmod(0o600)
        self.config = self.config_dir / 'server.json'
        c = dict(schemaVersion=1, mode='production-lan', serverName='Preserved family', network=dict(interfaceName='eno1', bindAddress='192.168.1.10', allowedSubnet='192.168.1.0/24', port=9443, allowedOrigin='https://192.168.1.10:9443'), tls=dict(certificateFile=str(self.config_dir/'server.crt'), privateKeyFile=str(self.config_dir/'server.key')), secrets=dict(credentialHashKeyFile=str(self.config_dir/'credential-hash.key')), database=dict(socketDirectory=str(self.root/'run/little-game-hub'),port=55432,database='little_game_hub',user='little-game-hub',maxConnections=12,connectTimeoutMs=2000,queryTimeoutMs=2000))
        self.config.write_text(json.dumps(c))
        self.config.chmod(0o600)
        self.launcher = self.root / 'usr/local/sbin/little-game-hub'
        shutil.copy2(LEGACY / 'Install', self.launcher)
        self.launcher.chmod(0o755)
        self.state = self.data / 'installer-state.json'
        # Strip ONLY top-level dispatch and root prefix initialization; all
        # implementation functions, constants and production TEST_MODE remain.
        source = install_source.read_text().split('\ntrap installer_exit EXIT')[0]
        source = source.replace("ROOT_PREFIX=''", 'ROOT_PREFIX=$FIXTURE_ROOT', 1)
        self.harness = self.root / 'harness'
        self.harness.write_text(source + '\n' + self.seams())
        self.harness.chmod(0o700)
        result = self.run_script('write_units; render_legacy_application_unit >"$APP_UNIT"; write_sysusers_file')
        self.assertEqual(result.returncode, 0, result.stderr)
        # Independent byte oracle: parse (never execute) pinned old package's
        # heredoc templates, instead of trusting current renderers as their oracle.
        import string
        mapping = dict(OWNER_MARKER='little-game-hub-lan-installer-v1', APP_USER='little-game-hub', DB_USER='little-game-hub-db', SERVICE_GROUP='little-game-hub', DATA_ROOT=str(self.data), PGDATA=str(self.pg), PG_BIN='/usr/lib/postgresql/16/bin', DB_PORT='55432', SOCKET_DIR=str(self.root/'run/little-game-hub'), CURRENT_LINK=str(self.old.parent.parent/'current'), CONFIG_FILE=str(self.config), NODE_BIN=str(self.old.parent.parent/'current/node/bin/node'))
        old_script = (LEGACY/'Install').read_text()
        for variable, path in [('APP_UNIT', self.root/'etc/systemd/system/little-game-hub.service'), ('DB_UNIT', self.root/'etc/systemd/system/little-game-hub-db.service'), ('SYSUSERS_FILE', self.root/'etc/sysusers.d/little-game-hub.conf')]:
            template = old_script.split('cat >"$'+variable+'" <<EOF\n', 1)[1].split('\nEOF', 1)[0]+'\n'
            self.assertEqual(path.read_text(), string.Template(template).substitute(mapping))
        self.baseline = self.identities()

    def rehash_bundle(self):
        paths = [self.incoming / 'Install', self.incoming / 'Host', *[p for p in (self.incoming/'payload').rglob('*') if p.is_file()]]
        (self.incoming / 'MANIFEST.sha256').write_text(''.join(f'{sha(p)}  {p.relative_to(self.incoming)}\n' for p in sorted(paths)))

    def seams(self):
        return '''
BUNDLE_ROOT="$ROOT_PREFIX/incoming"; PAYLOAD_DIR="$BUNDLE_ROOT/payload"; RELEASE_JSON="$PAYLOAD_DIR/release.json"; ARTIFACT_INSTALL="$BUNDLE_ROOT/Install"
PG_BIN=/usr/lib/postgresql/16/bin; NODE_BIN="$CURRENT_LINK/node/bin/node"
BOOTSTRAP_NODE_BIN="$PAYLOAD_DIR/runtime/node/bin/node"
validate_distro() { DISTRO_ID=ubuntu; DISTRO_VERSION=24.04; }
detect_postgresql_prerequisite() { PG_BIN=/usr/lib/postgresql/16/bin; }
validate_accounts_readonly() { APP_UID=0; DB_UID=0; APP_GID=0; }
repair_db_primary_gid() { echo 0; }
repair_validate_pgtools() { :; }
detect_host_identity() { HOST_ID_SHA256=$(printf fixture-machine | sha256sum | cut -d ' ' -f1); }
select_network() { INTERFACE_NAME=eno1; BIND_ADDRESS=192.168.1.10; ALLOWED_SUBNET=192.168.1.0/24; GATEWAY=192.168.1.1; }
prerequisite_gaps() { :; }
run_as_app() { env -i PATH=/usr/bin:/bin HOME=/nonexistent "$@"; }
run_as_db() { die 'unexpected real database subprocess in disposable seam'; }
create_fresh_accounts() { die 'repair attempted account creation'; }
generate_first_install_secrets() { die 'repair attempted identity generation'; }
initialize_database_cluster() { die 'repair attempted initdb'; }
provision_application_database() { die 'repair attempted database provisioning'; }
apply_migrations() { die 'repair attempted migrations'; }
service_command() {
  local action=$1 unit=${*: -1}
  if [[ $action == is-active ]]; then [[ -e "$ROOT_PREFIX/$unit.active" ]]; return; fi
  if [[ $action == show ]]; then
    if [[ $* == *ActiveState* ]]; then [[ -e "$ROOT_PREFIX/$unit.active" ]] && echo active || echo inactive; return 0; fi
    case "$2" in
      --property=FragmentPath) [[ $unit == little-game-hub.service ]] && echo "$APP_UNIT" || echo "$DB_UNIT" ;;
      --property=DropInPaths) echo ;;
      --property=User) [[ $unit == little-game-hub.service ]] && echo "$APP_USER" || echo "$DB_USER" ;;
      --property=Group) echo "$SERVICE_GROUP" ;;
      --property=Environment) [[ $unit == little-game-hub.service ]] && echo NODE_ENV=production || echo ;;
      --property=ExecStart) [[ $unit == little-game-hub.service ]] && echo "{ path=$NODE_BIN ; argv[]=$NODE_BIN $CURRENT_LINK/server/dist/src/cli.js start --config $CONFIG_FILE --acknowledgement I_ACKNOWLEDGE_PRIVATE_LAN_LISTENING ; ignore_errors=no ; start_time=[n/a] ; stop_time=[n/a] ; pid=0 ; code=(null) ; status=0/0 }" || echo "{ path=$PG_BIN/postgres ; argv[]=$PG_BIN/postgres -D $PGDATA -p $DB_PORT -k $SOCKET_DIR -c listen_addresses= -c unix_socket_group=$SERVICE_GROUP -c unix_socket_permissions=0770 ; ignore_errors=no ; start_time=[n/a] ; stop_time=[n/a] ; pid=0 ; code=(null) ; status=0/0 }" ;;
      *) return 98 ;;
    esac
    return 0
  fi
  printf '%s %s\\n' "$action" "$unit" >>"$ROOT_PREFIX/actions"
  case "$action" in start) touch "$ROOT_PREFIX/$unit.active";; stop) rm -f "$ROOT_PREFIX/$unit.active";; daemon-reload) :;; *) return 98;; esac
}
repair_prove_offline() { [[ ! -e "$PGDATA/postmaster.pid" ]]; }
repair_database_posture() { :; }
wait_for_database() { :; }
verify_database_ledger() { [[ ${FAIL_LEDGER:-0} != 1 ]]; }
readiness_check() { [[ ${FAIL_READY:-0} != 1 ]]; }
certificate_pin() { echo 'sha256/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA='; }
'''

    def run_script(self, script, extra=None):
        import shlex
        env = dict(os.environ, FIXTURE_ROOT=str(self.root), TMPDIR=str(self.root))
        env.update(extra or {})
        return subprocess.run(['/bin/bash', '-c', '. ' + shlex.quote(str(self.harness)) + '; COMMAND=preview; ' + script, 'harness', 'help'], text=True, capture_output=True, timeout=120, env=env)

    def identities(self):
        return {str(p): (p.read_bytes(), p.stat().st_uid, p.stat().st_gid, p.stat().st_mode & 0o777, p.stat().st_mtime_ns) for p in self.config_dir.iterdir()}

    def preview(self):
        result = self.run_script('mktemp() { printf "preview attempted scratch write\\n" >&2; return 90; }; preview_command')
        self.assertEqual(result.returncode, 0, result.stderr)
        return json.loads(result.stdout)

    def repair(self, preview, tail='', extra=None):
        import shlex
        return self.run_script("trap installer_exit EXIT; trap 'handle_signal TERM 143' TERM; repair_command --yes --reviewed-context " + shlex.quote(json.dumps(preview)) + ' --repair-acknowledgement ' + ACK + tail, extra)

    def assert_preserved(self):
        self.assertEqual(self.identities(), self.baseline)
        self.assertEqual((self.backups/'prior-backup').read_text(), 'must retain\n')
        self.assertEqual((self.pg/'rows-sessions-receipts').read_text(), 'populated predecessor sentinel, not a real DB\n')


class RepairProductionTransaction(RepairTransactionFixture, unittest.TestCase):
    """Positive/fault transactions of the reviewed six-migration repair package."""

    def test_bundle_requires_incoming_repair_validator(self):
        checker = self.incoming/'payload/runtime/server/dist/src/repair-check-cli.js'
        checker.unlink()
        self.rehash_bundle()
        result = self.run_script('validate_bundle')
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('bundle runtime is incomplete: server/dist/src/repair-check-cli.js', result.stderr)

    def test_missing_recovery_helper_is_rejected_even_if_manifest_rehashed(self):
        (self.incoming / 'payload/runtime/desktop/repair-recovery.py').unlink()
        self.rehash_bundle()
        result = self.run_script('validate_bundle')
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('bundle runtime is incomplete: desktop/repair-recovery.py', result.stderr)

    def test_preview_and_complete_positive_transition_to_normal_state(self):
        before = sorted(str(p.relative_to(self.root)) for p in self.root.rglob('*'))
        preview = self.preview()
        self.assertEqual(preview['operation'], 'repair')
        self.assertEqual(preview['port'], 9443)
        self.assertEqual(set(preview['repair']), {'sourceRevision', 'hostFingerprint', 'inputFingerprint', 'certificatePin', 'applicationService', 'databaseService'})
        self.assertEqual(sorted(str(p.relative_to(self.root)) for p in self.root.rglob('*')), before)
        result = self.repair(preview)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertTrue(json.loads(self.state.read_text())['installed'])
        self.assertEqual(json.loads(self.state.read_text())['releaseId'], '0.1.14-0123456789abcdef')
        self.assertEqual(sha(self.launcher), sha(self.incoming/'Install'))
        unit = self.root/'etc/systemd/system/little-game-hub.service'
        self.assertIn('RestrictAddressFamilies=AF_UNIX AF_INET AF_NETLINK\n', unit.read_text())
        self.assertEqual(json.loads(self.state.read_text())['appUnitSha256'], sha(unit))
        self.assertIn('daemon-reload daemon-reload', (self.root/'actions').read_text())
        self.assertEqual(self.run_script('status_command').returncode, 0)
        journals = list(self.backups.glob('repair-*/journal.json'))
        self.assertEqual(len(journals), 1)
        self.assertEqual(json.loads(journals[0].read_text())['phase'], 'complete')
        self.assert_preserved()

    def test_launcher_drift_during_stop_is_not_overwritten_or_snapshotted(self):
        preview = self.preview()
        injection = '''
body=$(declare -f service_command); eval "${body/service_command/fixture_service_command}"
service_command() {
  local rc=0
  fixture_service_command "$@" || rc=$?
  if [[ $1 == stop && ! -e $ROOT_PREFIX/drift-injected ]]; then
    printf '\\n# concurrent modification\\n' >>"$INSTALLED_LAUNCHER"
    touch "$ROOT_PREFIX/drift-injected"
  fi
  return "$rc"
}
'''
        self.harness.write_text(self.harness.read_text() + injection)
        result = self.repair(preview)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('pinned legacy launcher', result.stderr)
        self.assertTrue(self.launcher.read_text().endswith('# concurrent modification\n'))
        self.assertFalse(list(self.backups.glob('repair-*/snapshot/recovery.tar')))
        self.assertNotIn('start ', (self.root/'actions').read_text())
        self.assert_preserved()

    def test_preflight_refusals_do_not_mutate_or_start_services(self):
        import shlex
        cases = [
            ('marker-only release', 'mv "$RELEASES_DIR/$LEGACY_RELEASE" "$ROOT_PREFIX/held-release"; mkdir "$RELEASES_DIR/$LEGACY_RELEASE"; printf "%s\\n" "$OWNER_MARKER" >"$RELEASES_DIR/$LEGACY_RELEASE/.installer-owner"', 'rm "$RELEASES_DIR/$LEGACY_RELEASE/.installer-owner"; rmdir "$RELEASES_DIR/$LEGACY_RELEASE"; mv "$ROOT_PREFIX/held-release" "$RELEASES_DIR/$LEGACY_RELEASE"'),
            ('wrong launcher', 'printf "\\n# foreign\\n" >>"$INSTALLED_LAUNCHER"', 'cp "$ROOT_PREFIX/original-launcher" "$INSTALLED_LAUNCHER"'),
            ('launcher staging link', 'ln -s "$CONFIG_FILE" "$INSTALLED_LAUNCHER.new"', 'rm "$INSTALLED_LAUNCHER.new"'),
            ('unit bytes', 'printf "\\n# foreign\\n" >>"$APP_UNIT"', 'render_legacy_application_unit >"$APP_UNIT"'),
            ('drop-in', 'mkdir "$APP_UNIT.d"', 'rmdir "$APP_UNIT.d"'),
            ('linked state', 'ln -s /does-not-exist "$STATE_FILE"', 'rm "$STATE_FILE"'),
            ('hard-linked config', 'ln "$CONFIG_FILE" "$ROOT_PREFIX/config-hardlink"', 'rm "$ROOT_PREFIX/config-hardlink"'),
            ('missing identity', 'mv "$HASH_KEY" "$ROOT_PREFIX/key-held"', 'mv "$ROOT_PREFIX/key-held" "$HASH_KEY"'),
        ]
        shutil.copy2(self.launcher, self.root/'original-launcher')
        for name, mutate, undo in cases:
            with self.subTest(name=name):
                self.assertEqual(self.run_script(mutate).returncode, 0)
                result = self.run_script('preview_command')
                self.assertNotEqual(result.returncode, 0)
                self.assertFalse((self.root/'actions').exists())
                self.assertEqual(self.run_script(undo).returncode, 0)
        self.assert_preserved()

    def test_modified_old_code_rehashed_manifest_and_launcher_are_refused(self):
        target = self.old/'server/dist/src/cli.js'
        target.write_text(target.read_text() + '\n// tampered\n')
        (self.old/'.release-manifest.sha256').write_text(''.join(f'{sha(p)}  {p.relative_to(self.old)}\n' for p in sorted(self.old.rglob('*'), key=str) if p.is_file() and p.name not in ['.installer-owner', '.release-manifest.sha256']))
        result = self.run_script('preview_command')
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('pinned', result.stderr)
        self.assertFalse(self.state.exists())
        self.assert_preserved()

    def test_context_drift_fails_before_service_actions(self):
        preview = self.preview()
        self.config.write_text(self.config.read_text() + '\n')
        self.baseline = self.identities()
        result = self.repair(preview)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('context changed', result.stderr)
        self.assertFalse((self.root/'actions').exists())
        self.assertFalse(self.state.exists())
        self.assert_preserved()

    def test_ready_failure_keeps_data_snapshot_and_journal_without_old_app_start(self):
        preview = self.preview()
        result = self.repair(preview, extra={'FAIL_READY':'1'})
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse(self.state.exists())
        self.assertEqual(os.readlink(self.old.parent.parent/'current'), 'releases/'+self.old.name)
        self.assertEqual(sha(self.launcher), sha(LEGACY/'Install'))
        unit = self.root/'etc/systemd/system/little-game-hub.service'
        self.assertIn('RestrictAddressFamilies=AF_UNIX AF_INET\n', unit.read_text())
        self.assertNotIn('AF_NETLINK', unit.read_text())
        self.assertEqual(len(list(self.backups.glob('repair-*/snapshot/recovery.tar'))), 1)
        self.assertEqual(self.run_script('preview_command').returncode, 1, 'incomplete journal must block retry')
        actions = (self.root/'actions').read_text().splitlines()
        self.assertEqual(actions.count('start little-game-hub.service'), 1)
        self.assertFalse((self.root/'little-game-hub.service.active').exists())
        self.assert_preserved()

    def test_snapshot_start_launcher_state_and_signal_failures_preserve_recovery(self):
        base_harness = self.harness.read_text()
        faults = {
            'snapshot': 'tar() { return 23; }',
            'start': '''body=$(declare -f service_command); eval "${body/service_command/fixture_service_command}"
service_command() { if [[ $1 == start ]]; then return 24; fi; fixture_service_command "$@"; }''',
            'launcher': '''body=$(declare -f copy_management_launcher); eval "${body/copy_management_launcher/fixture_copy_management_launcher}"
copy_management_launcher() { fixture_copy_management_launcher; return 25; }''',
            'state': '''body=$(declare -f repair_publish_state); eval "${body/repair_publish_state/fixture_repair_publish_state}"
repair_publish_state() { fixture_repair_publish_state "$@"; return 26; }''',
            'signal': '''body=$(declare -f repair_snapshot); eval "${body/repair_snapshot/fixture_repair_snapshot}"
repair_snapshot() { fixture_repair_snapshot "$@"; kill -TERM $$; }''',
        }
        for name, inject in faults.items():
            with self.subTest(fault=name):
                self.harness.write_text(base_harness)
                preview = self.preview()
                self.harness.write_text(base_harness + '\n' + inject + '\n')
                result = self.repair(preview)
                self.assertNotEqual(result.returncode, 0, name)
                if name == 'signal': self.assertEqual(result.returncode, 143)
                self.assertFalse(self.state.exists(), name)
                self.assertEqual(os.readlink(self.old.parent.parent/'current'), 'releases/'+self.old.name)
                self.assertEqual(sha(self.launcher), sha(LEGACY/'Install'))
                unit = self.root/'etc/systemd/system/little-game-hub.service'
                self.assertIn('RestrictAddressFamilies=AF_UNIX AF_INET\n', unit.read_text())
                self.assertNotIn('AF_NETLINK', unit.read_text())
                self.assertFalse((self.root/'little-game-hub.service.active').exists())
                self.assertFalse((self.root/'little-game-hub-db.service.active').exists())
                journal_dirs = list(self.backups.glob('repair-*'))
                self.assertEqual(len(journal_dirs), 1)
                self.assertNotEqual(json.loads((journal_dirs[0]/'journal.json').read_text())['phase'], 'complete')
                self.assert_preserved()
                # Fixture reset only, after proving production retained recovery.
                for directory in journal_dirs: shutil.rmtree(directory)
        self.harness.write_text(base_harness)

    def test_incomplete_ledger_refuses_app_start_without_provisioning_or_migration(self):
        preview = self.preview()
        result = self.repair(preview, extra={'FAIL_LEDGER':'1'})
        self.assertNotEqual(result.returncode, 0)
        self.assertNotIn('start little-game-hub.service', (self.root/'actions').read_text())
        self.assertFalse(self.state.exists())
        self.assert_preserved()


class CurrentRepairRefusal(RepairTransactionFixture, unittest.TestCase):
    """The current package must reject the pinned historical layout, without writes."""
    def install_source(self):
        return SOURCE

    def configure_incoming(self, release):
        runtime = self.incoming/'payload/runtime'
        migrations = ['001_phase_b.sql', '002_match_lifecycle.sql',
                      '003_operations_readiness.sql', '004_capture_globe.sql',
                      '005_multiplayer_consent.sql', '006_viewer_membership.sql',
                      '007_pairing_requests.sql']
        games = ['battleship.naval.v1', 'capture-globe.conquest.v1',
                 'checkers.american.v1', 'chess.casual.v1']
        release['schemaMigrations'] = migrations
        release['supportedGames'] = games
        (runtime/'schema-migrations.json').write_text(json.dumps(migrations))
        (runtime/'runtime-games.json').write_text(json.dumps(games))
        shutil.copy2(SOURCE.parents[2]/'server/migrations/007_pairing_requests.sql',
                     runtime/'server/migrations/007_pairing_requests.sql')
        # The harness never executes these incoming administrative entry points.
        for name in ['pairing-requests-cli.js', 'device-status-cli.js', 'device-status.js']:
            (runtime/'server/dist/src'/name).write_text('// disposable current-package fixture\n')

    def fingerprint(self):
        return {str(p.relative_to(self.root)): (p.lstat().st_mode, p.lstat().st_uid,
                p.lstat().st_gid, p.lstat().st_mtime_ns,
                os.readlink(p) if p.is_symlink() else sha(p) if p.is_file() else None)
                for p in self.root.rglob('*')}

    def test_current_bundle_refuses_six_migration_repair_without_mutation(self):
        result = self.run_script('validate_bundle')
        self.assertEqual(result.returncode, 0, result.stderr)
        before = self.fingerprint()
        result = self.run_script('preview_command')
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('repair requires exactly the original six migrations', result.stderr)
        self.assertEqual(self.fingerprint(), before)
        self.assertFalse(self.state.exists())
        self.assertFalse((self.root/'actions').exists())
        self.assert_preserved()

    def test_current_repair_command_refuses_before_context_check_or_mutation(self):
        result = self.run_script('validate_bundle')
        self.assertEqual(result.returncode, 0, result.stderr)
        before = self.fingerprint()
        result = self.repair({})
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('repair requires exactly the original six migrations', result.stderr)
        self.assertNotIn('reviewed deployment context changed', result.stderr)
        self.assertEqual(self.fingerprint(), before)
        self.assertFalse(self.state.exists())
        self.assertFalse((self.root/'actions').exists())
        self.assert_preserved()

    def test_rehashed_six_migration_incoming_is_not_a_current_bundle(self):
        ledger = self.incoming/'payload/runtime/schema-migrations.json'
        ledger.write_text(json.dumps(json.loads(ledger.read_text())[:-1]))
        self.rehash_bundle()
        before = self.fingerprint()
        result = self.run_script('validate_bundle')
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('bundle migration ledger is not the reviewed production ledger', result.stderr)
        self.assertEqual(self.fingerprint(), before)


class RepairPublicationAndRecovery(unittest.TestCase):
    """Real filesystem/journal/state algorithms, isolated from real services."""
    def setUp(self):
        self.assertEqual(os.geteuid(), 0)
        self.temp = tempfile.TemporaryDirectory(prefix='lgh-repair-core-meta-', dir=PRIVILEGED_TMPDIR)
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.data = self.root/'var/lib/little-game-hub'
        self.backup = self.root/'var/backups/little-game-hub/repair-fixture'
        self.backup.mkdir(parents=True)
        self.data.mkdir(parents=True)
        self.state = self.data/'installer-state.json'
        for directory in ['etc/little-game-hub', 'etc/systemd/system', 'etc/sysusers.d', 'usr/local/sbin', 'opt/little-game-hub/releases/new', 'opt/little-game-hub/releases/0.1.14-ae087c077ef8d0b8']:
            (self.root/directory).mkdir(parents=True, exist_ok=True)
        for name in ['app', 'db']:
            (self.root/'etc/systemd/system'/('little-game-hub'+('-db' if name=='db' else '')+'.service')).write_text('owned unit\n')
        (self.root/'etc/sysusers.d/little-game-hub.conf').write_text('owned sysusers\n')
        shutil.copy2(LEGACY/'Install', self.root/'usr/local/sbin/little-game-hub')
        self.launcher = self.root/'usr/local/sbin/little-game-hub'
        self.launcher.chmod(0o755)
        for release in [self.root/'opt/little-game-hub/releases/new', self.root/'opt/little-game-hub/releases/0.1.14-ae087c077ef8d0b8']:
            (release/'.installer-owner').write_text('little-game-hub-lan-installer-v1\n')
            (release/'schema-migrations.json').write_text('[]\n')
            (release/'.release-manifest.sha256').write_text('reviewed manifest\n')
        (self.root/'opt/little-game-hub/current').symlink_to('releases/0.1.14-ae087c077ef8d0b8')
        text = SOURCE.read_text().split('\ntrap installer_exit EXIT')[0].replace("ROOT_PREFIX=''", 'ROOT_PREFIX=$FIXTURE_ROOT', 1)
        self.harness = self.root/'harness'
        self.harness.write_text(text + '''
APP_UID=0; APP_GID=0; DB_UID=0; HOST_ID_SHA256=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
INTERFACE_NAME=eno1; BIND_ADDRESS=192.168.1.10; LAN_PORT=9443; SERVER_NAME='Preserved family'; PG_BIN=/usr/lib/postgresql/16/bin
NODE_BIN="$CURRENT_LINK/node/bin/node"; ROLLBACK_NEW_RELEASE=new
REPAIR_JOURNAL="$BACKUP_ROOT/repair-fixture/journal.json"
REPAIR_INPUT=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb
REPAIR_IDENTITIES=cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc
stop_and_verify_owned_services() { [[ ${UNCERTAIN_STOP:-0} != 1 ]]; }
repair_prove_offline() { [[ ${UNCERTAIN_OFFLINE:-0} != 1 ]]; }
''')

    def run_script(self, script):
        import shlex
        return subprocess.run(['/bin/bash','-c','. '+shlex.quote(str(self.harness))+'; '+script, 'harness', 'help'], env=dict(os.environ,FIXTURE_ROOT=str(self.root),TMPDIR=str(self.root)), text=True,capture_output=True,timeout=15)

    def test_install_release_refuses_dangling_destination_before_staging(self):
        destination = self.root/'opt/little-game-hub/releases/incoming-dangling'
        destination.symlink_to('unrelated-missing-target')
        payload = self.root/'test-payload'
        (payload/'runtime/node/bin').mkdir(parents=True)
        (payload/'runtime/node/bin/node').write_text('never executed\n')
        (payload/'docs').mkdir()
        (payload/'release.json').write_text('{}\n')
        before = sorted(str(p.relative_to(destination.parent)) for p in destination.parent.rglob('*'))
        result = self.run_script('PAYLOAD_DIR="$ROOT_PREFIX/test-payload"; RELEASE_JSON="$PAYLOAD_DIR/release.json"; install_release incoming-dangling')
        self.assertNotEqual(result.returncode, 0)
        self.assertTrue(destination.is_symlink())
        self.assertEqual(os.readlink(destination), 'unrelated-missing-target')
        self.assertEqual(sorted(str(p.relative_to(destination.parent)) for p in destination.parent.rglob('*')), before,
                         'unknown linked destination must refuse before making a staged release')

    def test_existing_release_requires_immutable_owned_single_link_tree(self):
        release = self.root/'owned-release'
        release.mkdir()
        (release/'.installer-owner').write_text('little-game-hub-lan-installer-v1\n')
        body = release/'payload.js'
        body.write_text('// known bytes\n')
        (release/'.release-manifest.sha256').write_text(f'{sha(body)}  payload.js\n')
        script = 'validate_installed_release "$ROOT_PREFIX/owned-release"'
        result = self.run_script(script)
        self.assertEqual(result.returncode, 0, result.stderr)
        mutations = [
            ('unowned file', lambda: os.chown(body,65534,65534), lambda: os.chown(body,0,0)),
            ('writable file', lambda: body.chmod(0o666), lambda: body.chmod(0o644)),
            ('special mode', lambda: body.chmod(0o4644), lambda: body.chmod(0o644)),
            ('writable root', lambda: release.chmod(0o777), lambda: release.chmod(0o755)),
            ('hardlink', lambda: os.link(body,self.root/'other-payload'), lambda: (self.root/'other-payload').unlink()),
        ]
        for name, mutate, undo in mutations:
            with self.subTest(name=name):
                mutate()
                result = self.run_script(script)
                undo()
                self.assertNotEqual(result.returncode, 0, name)

    def test_publication_is_journaled_before_state_and_hash_inode_match(self):
        result = self.run_script('repair_publish_state new "$RELEASES_DIR/new"')
        self.assertEqual(result.returncode, 0, result.stderr)
        journal = json.loads((self.backup/'journal.json').read_text())
        self.assertEqual(journal['expectedStateSha256'], sha(self.state))
        self.assertEqual(journal['expectedStateInode'], f'{self.state.stat().st_dev}:{self.state.stat().st_ino}')
        self.assertEqual(self.state.stat().st_mode & 0o777, 0o600)
        self.assertEqual(self.state.stat().st_nlink, 1)
        self.assertEqual(journal['phase'], 'publishing-state')

    def test_rollback_removes_only_own_published_state(self):
        result = self.run_script('repair_publish_state new "$RELEASES_DIR/new"; rollback_repair')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertFalse(self.state.exists())
        self.assertEqual(json.loads((self.backup/'journal.json').read_text())['phase'], 'failed-stopped')

    def test_concurrent_equivalent_state_is_not_removed(self):
        result = self.run_script('repair_publish_state new "$RELEASES_DIR/new"; cp "$STATE_FILE" "$DATA_ROOT/concurrent"; mv "$DATA_ROOT/concurrent" "$STATE_FILE"; rollback_repair')
        self.assertNotEqual(result.returncode, 0)
        self.assertTrue(self.state.exists())
        self.assertIn('not proven', result.stderr)

    def test_pending_publication_collision_survives_exit_cleanup(self):
        result = self.run_script('printf "unrelated pending state\\n" >"$DATA_ROOT/.installer-state-pending-$$"; trap installer_exit EXIT; repair_publish_state new "$RELEASES_DIR/new"')
        self.assertNotEqual(result.returncode, 0)
        pending = list(self.data.glob('.installer-state-pending-*'))
        self.assertEqual(len(pending), 1)
        self.assertEqual(pending[0].read_text(), 'unrelated pending state\n')

    def test_preexisting_state_is_never_clobbered(self):
        self.state.write_text('unrelated concurrent state\n')
        result = self.run_script('repair_publish_state new "$RELEASES_DIR/new"')
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(self.state.read_text(), 'unrelated concurrent state\n')

    def test_hardlinked_state_is_not_removed(self):
        result = self.run_script('repair_publish_state new "$RELEASES_DIR/new"; ln "$STATE_FILE" "$DATA_ROOT/other-link"; rollback_repair')
        self.assertNotEqual(result.returncode, 0)
        self.assertTrue(self.state.exists())
        self.assertTrue((self.data/'other-link').exists())

    def test_uncertain_stop_or_postmaster_never_removes_published_state(self):
        for variable in ['UNCERTAIN_STOP', 'UNCERTAIN_OFFLINE']:
            with self.subTest(variable=variable):
                if self.state.exists(): self.state.unlink()
                result = self.run_script('repair_publish_state new "$RELEASES_DIR/new"; '+variable+'=1; rollback_repair')
                self.assertNotEqual(result.returncode, 0)
                self.assertTrue(self.state.exists())


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--legacy-bundle', required=True, type=Path)
    parser.add_argument('--repair-install', type=Path, default=REPAIR_SOURCE)
    args, rest = parser.parse_known_args()
    LEGACY = args.legacy_bundle
    REPAIR_SOURCE = args.repair_install
    unittest.main(argv=[__file__, *rest])
