#!/usr/bin/env bash
set -euo pipefail
IFS=$'\n\t'
umask 077

repository=$(realpath -- "$(dirname -- "$0")/../../..")
work=$(mktemp -d /tmp/lgh-installer-test.XXXXXXXX)
cleanup() {
  [[ $work == /tmp/lgh-installer-test.* && -d $work ]] && rm -rf --one-file-system -- "$work"
}
trap cleanup EXIT INT TERM HUP
fake_host="$work/host"
setup_fake_host() {
  local root=$1
  mkdir -p -- "$root/etc" "$root/usr/lib" "$root/usr/sbin" "$root/var/tmp" "$root/sys/class/net/lan0/device/driver" "$root/fake-postgresql/bin"
  chmod 1777 "$root/var/tmp"
  cp -- /bin/true "$root/fake-postgresql/bin/postgres"
  printf 'ID=ubuntu\nVERSION_ID="24.04"\n' >"$root/usr/lib/os-release"
  ln -s ../usr/lib/os-release "$root/etc/os-release"
  printf '11111111111111111111111111111111\n' >"$root/etc/machine-id"
  printf '%s\n' '[{"ifname":"lan0","addr_info":[{"family":"inet","scope":"global","local":"192.168.50.10","prefixlen":24}]}]' >"$root/network-addresses.json"
  printf '%s\n' '[{"dst":"default","gateway":"192.168.50.1","dev":"lan0"}]' >"$root/network-routes.json"
  printf 'unrelated-config-must-survive\n' >"$root/etc/unrelated.conf"
  printf 'global-staging-parent-must-survive\n' >"$root/var/tmp/unrelated"
}
setup_fake_host "$fake_host"

# The bundle builder's content identity includes the privileged launcher.
grep -F 'find Install Host payload -type f' "$repository/deploy/lan-server/make-bundle.sh" >/dev/null
grep -F 'SHASUMS256.txt' "$repository/deploy/lan-server/fetch-node-runtime.mjs" >/dev/null
grep -F 'node:22.23.4-bookworm-slim' "$repository/deploy/lan-server/Dockerfile.build" >/dev/null
grep -F 'USER ${BUILDER_UID}:${BUILDER_GID}' "$repository/deploy/lan-server/Dockerfile.build" >/dev/null
grep -F 'git -C "$repository" archive' "$repository/deploy/lan-server/build-in-docker.sh" >/dev/null
grep -F 'Dir::Etc::sourceparts=-' "$repository/deploy/lan-server/Install" >/dev/null
grep -F 'create_main_cluster = false' "$repository/deploy/lan-server/Install" >/dev/null
! grep -R -E 'add-apt-repository|nodesource|apt\.postgresql\.org' "$repository/deploy/lan-server" >/dev/null
identity_probe="$work/identity-probe"
mkdir -p -- "$identity_probe/payload"
printf 'launcher-one\n' >"$identity_probe/Install"
printf 'host fixture\n' >"$identity_probe/Host"
printf 'payload\n' >"$identity_probe/payload/file"
identity_before=$(cd "$identity_probe" && find Install Host payload -type f -print0 | sort -z | xargs -0 sha256sum | sha256sum | awk '{print $1}')
printf 'launcher-two\n' >"$identity_probe/Install"
identity_after=$(cd "$identity_probe" && find Install Host payload -type f -print0 | sort -z | xargs -0 sha256sum | sha256sum | awk '{print $1}')
[[ $identity_before != "$identity_after" ]]

make_bundle() {
  local destination=$1 release_id=$2 games=${3:-'["battleship.naval.v1","capture-globe.conquest.v1","checkers.american.v1","chess.casual.v1"]'} launcher_tag=${4:-}
  mkdir -p -- "$destination/payload/runtime/server/dist/src" "$destination/payload/runtime/server/migrations" "$destination/payload/runtime/node/bin" "$destination/payload/docs"
  cp -- "$repository/deploy/lan-server/Install" "$destination/Install"
  cp -- "$repository/deploy/lan-server/Host" "$destination/Host"
  mkdir -p -- "$destination/payload/runtime/desktop"
  cp -- "$repository/deploy/lan-server/repair-recovery.py" "$destination/payload/runtime/desktop/repair-recovery.py"
  [[ -z $launcher_tag ]] || printf '\n# test launcher variant: %s\n' "$launcher_tag" >>"$destination/Install"
  chmod 0755 "$destination/Install"
  printf '#!/usr/bin/env node\n' >"$destination/payload/runtime/server/dist/src/cli.js"
  printf '#!/usr/bin/env node\n' >"$destination/payload/runtime/server/dist/src/admin-cli.js"
  printf '#!/usr/bin/env node\n' >"$destination/payload/runtime/server/dist/src/pairing-requests-cli.js"
  printf '// disposable private device reader fixture\n' >"$destination/payload/runtime/server/dist/src/device-status-cli.js"
  printf '// disposable private device snapshot fixture\n' >"$destination/payload/runtime/server/dist/src/device-status.js"
  printf '#!/usr/bin/env node\n' >"$destination/payload/runtime/server/dist/src/operations-cli.js"
  printf '// disposable required runtime inventory fixture\n' >"$destination/payload/runtime/server/dist/src/repair-check-cli.js"
  printf 'export const SCHEMA_MIGRATIONS=[];\n' >"$destination/payload/runtime/server/dist/src/schema.js"
  printf '{"name":"@little-game-hub/server","type":"module"}\n' >"$destination/payload/runtime/server/package.json"
  cp -- "$repository"/server/migrations/*.sql "$destination/payload/runtime/server/migrations/"
  printf '%s\n' '["001_phase_b.sql","002_match_lifecycle.sql","003_operations_readiness.sql","004_capture_globe.sql","005_multiplayer_consent.sql","006_viewer_membership.sql","007_pairing_requests.sql"]' >"$destination/payload/runtime/schema-migrations.json"
  printf '%s\n' "$games" >"$destination/payload/runtime/runtime-games.json"
  printf '%s\n' '{"protocolVersion":3}' >"$destination/payload/runtime/runtime-protocol.json"
  printf '%s\n' '[]' >"$destination/payload/runtime/runtime-dependencies.json"
  cp -- "$(command -v node)" "$destination/payload/runtime/node/bin/node"
  chmod 0755 "$destination/payload/runtime/node/bin/node"
  printf 'Node.js test fixture license placeholder\n' >"$destination/payload/runtime/node/LICENSE"
  printf '%s\n' 'b8492284c76a54baf58d61668dd0e41ee0fc98adabf9503d30f05d08f55b4406  node-v22.23.4-linux-x64.tar.gz' >"$destination/payload/runtime/node/SHASUMS256.txt"
  cp -- "$destination/payload/runtime/node/SHASUMS256.txt" "$destination/payload/runtime/node/archive.sha256"
  printf 'operations fixture\n' >"$destination/payload/docs/OPERATIONS.md"
  jq -n --arg releaseId "$release_id" --argjson games "$games" --argjson migrations "$(cat "$destination/payload/runtime/schema-migrations.json")" '{schemaVersion:1,protocolVersion:3,supportedGames:$games,schemaMigrations:$migrations,releaseId:$releaseId,applicationVersion:"0.1.14",sourceRevision:"0000000000000000000000000000000000000000",sourceTreeState:"modified",sourceDateEpoch:1,builtWithNode:"24.21.0",nodeRange:">=22.22.0 <23",bundledNodeVersion:"22.23.4",bundledNodeArchive:"node-v22.23.4-linux-x64.tar.gz",bundledNodeSha256:"b8492284c76a54baf58d61668dd0e41ee0fc98adabf9503d30f05d08f55b4406",buildSafety:"official Node SHASUMS256 verified; test fixture"}' >"$destination/payload/release.json"
  (cd "$destination" && find Install Host payload -type f -print0 | sort -z | xargs -0 sha256sum) >"$destination/MANIFEST.sha256"
  chmod -R go-w "$destination"
}

bundle_one="$work/bundle-one"
bundle_two="$work/bundle-two"
bundle_three="$work/bundle-three"
bundle_stop="$work/bundle-stop"
bundle_migration="$work/bundle-migration"
bundle_launcher="$work/bundle-launcher"
bundle_state="$work/bundle-state"
bundle_signal="$work/bundle-signal"
bundle_wrong_game="$work/bundle-wrong-game"
bundle_unsupported_node="$work/bundle-unsupported-node"
make_bundle "$bundle_one" '0.1.14-1111111111111111'
make_bundle "$bundle_two" '0.1.14-2222222222222222'
make_bundle "$bundle_three" '0.1.14-3333333333333333'
make_bundle "$bundle_stop" '0.1.14-4444444444444444'
make_bundle "$bundle_migration" '0.1.14-5555555555555555'
make_bundle "$bundle_launcher" '0.1.14-6666666666666666' '["battleship.naval.v1","capture-globe.conquest.v1","checkers.american.v1","chess.casual.v1"]' launcher-failure
make_bundle "$bundle_state" '0.1.14-7777777777777777' '["battleship.naval.v1","capture-globe.conquest.v1","checkers.american.v1","chess.casual.v1"]' state-failure
make_bundle "$bundle_signal" '0.1.14-8888888888888888' '["battleship.naval.v1","capture-globe.conquest.v1","checkers.american.v1","chess.casual.v1"]' signal-failure
make_bundle "$bundle_wrong_game" '0.1.14-9999999999999999' '["chess.casual.v1"]'
make_bundle "$bundle_unsupported_node" '0.1.14-aaaaaaaaaaaaaaaa'
jq '.bundledNodeVersion="23.0.0" | .bundledNodeArchive="node-v23.0.0-linux-x64.tar.gz"' \
  "$bundle_unsupported_node/payload/release.json" >"$bundle_unsupported_node/payload/release.json.new"
mv -- "$bundle_unsupported_node/payload/release.json.new" "$bundle_unsupported_node/payload/release.json"
(cd "$bundle_unsupported_node" && find Install Host payload -type f -print0 | sort -z | xargs -0 sha256sum) >"$bundle_unsupported_node/MANIFEST.sha256"

run_installer() {
  env LGH_INSTALLER_TEST_MODE=I_ACKNOWLEDGE_DISPOSABLE_FAKE_HOST LGH_TEST_ROOT="$fake_host" "$@"
}

run_on_host() {
  local root=$1
  shift
  env LGH_INSTALLER_TEST_MODE=I_ACKNOWLEDGE_DISPOSABLE_FAKE_HOST LGH_TEST_ROOT="$root" "$@"
}

host_unsupported_node="$work/host-unsupported-node"
setup_fake_host "$host_unsupported_node"
if run_on_host "$host_unsupported_node" "$bundle_unsupported_node/Install" install --yes \
  >"$work/unsupported-node.log" 2>&1; then
  printf 'expected unsupported bundled Node version refusal\n' >&2
  exit 1
fi
grep -F 'bundle release metadata is invalid' "$work/unsupported-node.log" >/dev/null
[[ ! -e $host_unsupported_node/opt/little-game-hub ]]

# Missing jq/PostgreSQL is diagnosed before jq-dependent bundle parsing. Package
# provisioning is separate from deployment --yes and requires its own exact token.
host_bootstrap_refusal="$work/host-bootstrap-refusal"
setup_fake_host "$host_bootstrap_refusal"
if LGH_TEST_FORCE_MISSING_PREREQUISITES=jq,postgresql-server run_on_host "$host_bootstrap_refusal" \
  "$bundle_one/Install" install --yes >"$work/bootstrap-refusal.log" 2>&1; then
  printf 'expected missing-prerequisite guided refusal\n' >&2
  exit 1
fi
grep -F -- '--provision-prerequisites' "$work/bootstrap-refusal.log" >/dev/null
[[ ! -e $host_bootstrap_refusal/prerequisite-actions.log ]]

host_bootstrap_confirmation="$work/host-bootstrap-confirmation"
setup_fake_host "$host_bootstrap_confirmation"
if LGH_TEST_FORCE_MISSING_PREREQUISITES=jq,postgresql-server run_on_host "$host_bootstrap_confirmation" \
  "$bundle_one/Install" install --yes --provision-prerequisites >"$work/bootstrap-confirmation.log" 2>&1; then
  printf 'expected noninteractive prerequisite-confirmation refusal\n' >&2
  exit 1
fi
grep -F 'needs a terminal or --confirm-prerequisite-provisioning' "$work/bootstrap-confirmation.log" >/dev/null
[[ ! -e $host_bootstrap_confirmation/prerequisite-actions.log ]]
if LGH_TEST_FORCE_MISSING_PREREQUISITES=jq run_on_host "$host_bootstrap_confirmation" \
  "$bundle_one/Install" install --yes --provision-prerequisites \
  --confirm-prerequisite-provisioning WRONG_TOKEN >"$work/bootstrap-wrong-token.log" 2>&1; then
  printf 'expected wrong prerequisite-confirmation token refusal\n' >&2
  exit 1
fi
grep -F 'acknowledgement token is incorrect' "$work/bootstrap-wrong-token.log" >/dev/null
[[ ! -e $host_bootstrap_confirmation/prerequisite-actions.log ]]

host_bootstrap_unsupported="$work/host-bootstrap-unsupported"
setup_fake_host "$host_bootstrap_unsupported"
printf 'ID=ubuntu\nVERSION_ID="22.04"\n' >"$host_bootstrap_unsupported/usr/lib/os-release"
if LGH_TEST_FORCE_MISSING_PREREQUISITES=jq run_on_host "$host_bootstrap_unsupported" \
  "$bundle_one/Install" install --yes --provision-prerequisites \
  --confirm-prerequisite-provisioning I_ACKNOWLEDGE_UBUNTU_24_04_OFFICIAL_REPOSITORY_PROVISIONING \
  >"$work/bootstrap-unsupported.log" 2>&1; then
  printf 'expected unsupported Ubuntu prerequisite-provisioning refusal\n' >&2
  exit 1
fi
grep -F 'supports only amd64 Ubuntu 24.04' "$work/bootstrap-unsupported.log" >/dev/null
[[ ! -e $host_bootstrap_unsupported/prerequisite-actions.log ]]

host_bootstrap_failure="$work/host-bootstrap-failure"
setup_fake_host "$host_bootstrap_failure"
mkdir -p -- "$host_bootstrap_failure/etc/postgresql-common"
printf '# existing failure-test policy\nexit 0\n' >"$host_bootstrap_failure/usr/sbin/policy-rc.d"
chmod 0750 "$host_bootstrap_failure/usr/sbin/policy-rc.d"
printf 'create_main_cluster = true\n' >"$host_bootstrap_failure/etc/postgresql-common/createcluster.conf"
chmod 0600 "$host_bootstrap_failure/etc/postgresql-common/createcluster.conf"
failure_policy_before=$(sha256sum "$host_bootstrap_failure/usr/sbin/policy-rc.d" | awk '{print $1}')
failure_cluster_before=$(sha256sum "$host_bootstrap_failure/etc/postgresql-common/createcluster.conf" | awk '{print $1}')
if LGH_TEST_FORCE_MISSING_PREREQUISITES=jq LGH_TEST_FAIL_PREREQUISITE_PROVISIONING=1 \
  run_on_host "$host_bootstrap_failure" "$bundle_one/Install" install --yes --provision-prerequisites \
  --confirm-prerequisite-provisioning I_ACKNOWLEDGE_UBUNTU_24_04_OFFICIAL_REPOSITORY_PROVISIONING \
  >"$work/bootstrap-injected-failure.log" 2>&1; then
  printf 'expected injected prerequisite-provisioning failure\n' >&2
  exit 1
fi
grep -F 'injected prerequisite provisioning failure' "$work/bootstrap-injected-failure.log" >/dev/null
[[ $(sha256sum "$host_bootstrap_failure/usr/sbin/policy-rc.d" | awk '{print $1}') == "$failure_policy_before" ]]
[[ $(stat -c %a "$host_bootstrap_failure/usr/sbin/policy-rc.d") == 750 ]]
[[ $(sha256sum "$host_bootstrap_failure/etc/postgresql-common/createcluster.conf" | awk '{print $1}') == "$failure_cluster_before" ]]
[[ $(stat -c %a "$host_bootstrap_failure/etc/postgresql-common/createcluster.conf") == 600 ]]

host_bootstrap_success="$work/host-bootstrap-success"
setup_fake_host "$host_bootstrap_success"
mkdir -p -- "$host_bootstrap_success/etc/postgresql-common" "$host_bootstrap_success/var/lib/unrelated-service"
printf '# existing host policy\nexit 0\n' >"$host_bootstrap_success/usr/sbin/policy-rc.d"
chmod 0755 "$host_bootstrap_success/usr/sbin/policy-rc.d"
printf 'create_main_cluster = true\nother_setting = preserved\n' >"$host_bootstrap_success/etc/postgresql-common/createcluster.conf"
chmod 0640 "$host_bootstrap_success/etc/postgresql-common/createcluster.conf"
printf 'active-and-untouched\n' >"$host_bootstrap_success/var/lib/unrelated-service/state"
policy_before=$(sha256sum "$host_bootstrap_success/usr/sbin/policy-rc.d" | awk '{print $1}')
cluster_conf_before=$(sha256sum "$host_bootstrap_success/etc/postgresql-common/createcluster.conf" | awk '{print $1}')
policy_stat_before=$(stat -c '%u:%g:%a:%Y:%s' "$host_bootstrap_success/usr/sbin/policy-rc.d")
cluster_conf_stat_before=$(stat -c '%u:%g:%a:%Y:%s' "$host_bootstrap_success/etc/postgresql-common/createcluster.conf")
LGH_TEST_FORCE_MISSING_PREREQUISITES=jq,postgresql-server run_on_host "$host_bootstrap_success" \
  "$bundle_one/Install" install --yes --provision-prerequisites \
  --confirm-prerequisite-provisioning I_ACKNOWLEDGE_UBUNTU_24_04_OFFICIAL_REPOSITORY_PROVISIONING >/dev/null
[[ $(sha256sum "$host_bootstrap_success/usr/sbin/policy-rc.d" | awk '{print $1}') == "$policy_before" ]]
[[ $(stat -c '%u:%g:%a:%Y:%s' "$host_bootstrap_success/usr/sbin/policy-rc.d") == "$policy_stat_before" ]]
[[ $(sha256sum "$host_bootstrap_success/etc/postgresql-common/createcluster.conf" | awk '{print $1}') == "$cluster_conf_before" ]]
[[ $(stat -c '%u:%g:%a:%Y:%s' "$host_bootstrap_success/etc/postgresql-common/createcluster.conf") == "$cluster_conf_stat_before" ]]
[[ $(<"$host_bootstrap_success/var/lib/unrelated-service/state") == active-and-untouched ]]
grep -Fx 'official-ubuntu-24.04: jq openssl curl iproute2 postgresql-common postgresql-16 postgresql-client-16' \
  "$host_bootstrap_success/prerequisite-actions.log" >/dev/null
! grep -F 'unrelated' "$host_bootstrap_success/var/lib/little-game-hub/fake-systemd/actions.log" >/dev/null

run_installer "$bundle_one/Install" install --yes --server-name 'Family games'

state="$fake_host/var/lib/little-game-hub/installer-state.json"
config="$fake_host/etc/little-game-hub/server.json"
hash_key="$fake_host/etc/little-game-hub/credential-hash.key"
tls_key="$fake_host/etc/little-game-hub/server.key"
current="$fake_host/opt/little-game-hub/current"
[[ $(jq -r .releaseId "$state") == '0.1.14-1111111111111111' ]]
[[ $(readlink "$current") == 'releases/0.1.14-1111111111111111' ]]
[[ $(jq -r .nodeBinary "$state") == "$fake_host/opt/little-game-hub/current/node/bin/node" ]]
[[ -x $fake_host/opt/little-game-hub/releases/0.1.14-1111111111111111/node/bin/node ]]
[[ $(stat -c %s "$hash_key") == 32 ]]
credential_before=$(sha256sum "$hash_key" | awk '{print $1}')
tls_before=$(sha256sum "$tls_key" | awk '{print $1}')
game_before=$(sha256sum "$fake_host/var/lib/little-game-hub/postgresql/game-state" | awk '{print $1}')
[[ -L $fake_host/etc/os-release && $(readlink "$fake_host/etc/os-release") == ../usr/lib/os-release ]]
[[ $(stat -c %a "$fake_host/var/tmp") == 1777 ]]
[[ $(<"$fake_host/var/tmp/unrelated") == global-staging-parent-must-survive ]]
[[ $(stat -c %a "$fake_host/var/lib/little-game-hub") == 710 ]]
jq -e '.appUid==0 and .dbUid==0 and .appGid==0' "$state" >/dev/null

jq -e 'keys==["database","mode","network","schemaVersion","secrets","serverName","tls"] and .mode=="production-lan" and .network.interfaceName=="lan0" and .network.bindAddress=="192.168.50.10" and .network.allowedSubnet=="192.168.50.0/24" and .database.port==55432 and .database.user=="little-game-hub"' "$config" >/dev/null
grep -Fx 'RestrictAddressFamilies=AF_UNIX' "$fake_host/etc/systemd/system/little-game-hub-db.service" >/dev/null
grep -Fx 'RestrictAddressFamilies=AF_UNIX AF_INET AF_NETLINK' "$fake_host/etc/systemd/system/little-game-hub.service" >/dev/null
grep -F "ExecStart=$fake_host/opt/little-game-hub/current/node/bin/node " "$fake_host/etc/systemd/system/little-game-hub.service" >/dev/null
grep -F 'listen_addresses=' "$fake_host/etc/systemd/system/little-game-hub-db.service" >/dev/null
! grep -R -E 'ufw|iptables|nft|firewalld' "$fake_host/etc/systemd/system" >/dev/null
systemd-analyze verify \
  "$fake_host/etc/systemd/system/little-game-hub-db.service" \
  "$fake_host/etc/systemd/system/little-game-hub.service" \
  >"$work/systemd-verify.log" 2>&1 || { cat "$work/systemd-verify.log" >&2; exit 1; }

node --input-type=module - "$repository/server/dist/src/production-config.js" "$config" <<'NODE'
const {loadProductionConfig}=await import(`file://${process.argv[2]}`);
const config=JSON.parse(await (await import('node:fs/promises')).readFile(process.argv[3],'utf8'));
const loaded=await loadProductionConfig(process.argv[3],{lan0:[{address:'192.168.50.10',netmask:'255.255.255.0',family:'IPv4',mac:'00:11:22:33:44:55',internal:false,cidr:'192.168.50.10/24'}]});
if(loaded.config.network.allowedSubnet!=='192.168.50.0/24'||loaded.credentialHashKey.length!==32)process.exit(1);
loaded.credentialHashKey.fill(0);
NODE

installed="$fake_host/usr/local/sbin/little-game-hub"
run_installer "$installed" status >/dev/null
rm -f -- "$fake_host/var/lib/little-game-hub/fake-systemd/readiness-attempts"
LGH_TEST_READINESS_FAILURES=2 run_installer "$installed" status >/dev/null
[[ $(<"$fake_host/var/lib/little-game-hub/fake-systemd/readiness-attempts") == 3 ]]
rm -f -- "$fake_host/var/lib/little-game-hub/fake-systemd/readiness-attempts"

tree_fingerprint() {
  local root=$1
  {
    find "$root" -xdev -printf '%P|%y|%m|%U|%G|%s|%T@|%l\n' | LC_ALL=C sort
    while IFS= read -r file; do sha256sum "$file"; done < <(find "$root" -xdev -type f -print | LC_ALL=C sort)
  } | sha256sum | awk '{print $1}'
}
doctor_before=$(tree_fingerprint "$fake_host")
run_installer "$installed" doctor >/dev/null
[[ $(tree_fingerprint "$fake_host") == "$doctor_before" ]]

mv -- "$fake_host/run/lock/little-game-hub-installer.lock" "$work/installer.lock"
missing_lock_before=$(tree_fingerprint "$fake_host")
for read_only_command in status doctor; do
  if run_installer "$installed" "$read_only_command" >/dev/null 2>&1; then
    printf 'expected %s missing-lock refusal\n' "$read_only_command" >&2
    exit 1
  fi
  [[ ! -e $fake_host/run/lock/little-game-hub-installer.lock ]]
  [[ $(tree_fingerprint "$fake_host") == "$missing_lock_before" ]]
done
mv -- "$work/installer.lock" "$fake_host/run/lock/little-game-hub-installer.lock"

mv -- "$fake_host/fake-system-accounts.json" "$work/fake-system-accounts.json"
if run_installer "$installed" doctor >/dev/null 2>&1; then
  printf 'expected read-only doctor account-identity refusal\n' >&2
  exit 1
fi
[[ ! -e $fake_host/fake-system-accounts.json ]]
mv -- "$work/fake-system-accounts.json" "$fake_host/fake-system-accounts.json"

lock_file="$fake_host/run/lock/little-game-hub-installer.lock"
exec 8<>"$lock_file"
flock -n -x 8
if run_installer "$installed" status 8>&- >/dev/null 2>&1; then
  printf 'expected concurrent-operation lock refusal\n' >&2
  exit 1
fi
flock -u 8
exec 8>&-

pair_output=$(run_installer "$installed" pair 'Alex')
grep -F 'POST /v1/pairings/redeem' <<<"$pair_output" >/dev/null
grep -E 'pair_[A-Za-z0-9_-]{43}' <<<"$pair_output" >/dev/null

# Same-release rerun is a no-op for identity and persistent state.
run_installer "$bundle_one/Install" install --yes >/dev/null
[[ $(sha256sum "$hash_key" | awk '{print $1}') == "$credential_before" ]]
[[ $(sha256sum "$tls_key" | awk '{print $1}') == "$tls_before" ]]
[[ $(sha256sum "$fake_host/var/lib/little-game-hub/postgresql/game-state" | awk '{print $1}') == "$game_before" ]]

# A re-manifested bundle cannot reuse a release ID with different release content.
bundle_same_id_tampered="$work/bundle-same-id-tampered"
cp -a -- "$bundle_one" "$bundle_same_id_tampered"
printf 'same-id-content-tamper\n' >>"$bundle_same_id_tampered/payload/runtime/server/dist/src/cli.js"
(cd "$bundle_same_id_tampered" && find Install Host payload -type f -print0 | sort -z | xargs -0 sha256sum) >"$bundle_same_id_tampered/MANIFEST.sha256"
if run_installer "$bundle_same_id_tampered/Install" update --yes >/dev/null 2>&1; then
  printf 'expected same-release content-collision refusal\n' >&2
  exit 1
fi
[[ $(jq -r .releaseId "$state") == '0.1.14-1111111111111111' ]]

# A normal update retains the database/game state and both long-lived identities.
run_installer "$bundle_two/Install" update --yes >/dev/null
[[ $(jq -r .releaseId "$state") == '0.1.14-2222222222222222' ]]
[[ $(sha256sum "$hash_key" | awk '{print $1}') == "$credential_before" ]]
[[ $(sha256sum "$tls_key" | awk '{print $1}') == "$tls_before" ]]
[[ $(sha256sum "$fake_host/var/lib/little-game-hub/postgresql/game-state" | awk '{print $1}') == "$game_before" ]]

stable_state=$(sha256sum "$state" | awk '{print $1}')
stable_launcher=$(sha256sum "$installed" | awk '{print $1}')
stable_config=$(sha256sum "$config" | awk '{print $1}')
assert_recovered() {
  [[ $(readlink "$current") == 'releases/0.1.14-2222222222222222' ]]
  [[ $(jq -r .releaseId "$state") == '0.1.14-2222222222222222' ]]
  [[ $(sha256sum "$state" | awk '{print $1}') == "$stable_state" ]]
  [[ $(sha256sum "$installed" | awk '{print $1}') == "$stable_launcher" ]]
  [[ $(sha256sum "$config" | awk '{print $1}') == "$stable_config" ]]
  [[ $(sha256sum "$fake_host/var/lib/little-game-hub/postgresql/game-state" | awk '{print $1}') == "$game_before" ]]
  [[ $(sha256sum "$hash_key" | awk '{print $1}') == "$credential_before" ]]
  [[ -f $fake_host/var/lib/little-game-hub/fake-systemd/little-game-hub-db.service.active ]]
  [[ -f $fake_host/var/lib/little-game-hub/fake-systemd/little-game-hub.service.active ]]
}

# Exhausted bounded readiness retries restore release, cluster, config, launcher, and state.
rm -f -- "$fake_host/var/lib/little-game-hub/fake-systemd/readiness-attempts"
if LGH_TEST_READINESS_FAILURES=8 run_installer "$bundle_three/Install" update --yes >"$work/readiness-failure.log" 2>&1; then
  printf 'expected failed update after bounded readiness retries\n' >&2
  exit 1
fi
if [[ ! -f $fake_host/var/lib/little-game-hub/fake-systemd/little-game-hub-db.service.active || ! -f $fake_host/var/lib/little-game-hub/fake-systemd/little-game-hub.service.active ]]; then
  cat "$work/readiness-failure.log" >&2
  cat "$fake_host/var/lib/little-game-hub/fake-systemd/actions.log" >&2
  exit 1
fi
assert_recovered

# A failed database stop is verified before any cluster snapshot/copy.
rm -f -- "$fake_host/var/lib/little-game-hub/fake-systemd/stop-failure-injected"
if LGH_TEST_FAIL_STOP_ONCE=little-game-hub-db.service run_installer "$bundle_stop/Install" update --yes >/dev/null 2>&1; then
  printf 'expected verified-stop refusal\n' >&2
  exit 1
fi
assert_recovered

# Migration failure restores the exact stopped cluster and an intentionally changed config copy.
if LGH_TEST_FAIL_MIGRATION=1 LGH_TEST_MUTATE_CONFIG_BEFORE_FAIL=1 run_installer "$bundle_migration/Install" update --yes >/dev/null 2>&1; then
  printf 'expected migration failure\n' >&2
  exit 1
fi
assert_recovered

# Failures after launcher replacement and after state replacement restore both files.
if LGH_TEST_FAIL_LAUNCHER_WRITE=1 run_installer "$bundle_launcher/Install" update --yes >/dev/null 2>&1; then
  printf 'expected launcher replacement failure\n' >&2
  exit 1
fi
assert_recovered
if LGH_TEST_FAIL_STATE_WRITE=1 run_installer "$bundle_state/Install" update --yes >/dev/null 2>&1; then
  printf 'expected state replacement failure\n' >&2
  exit 1
fi
assert_recovered

# SIGTERM after release/launcher/state replacement still runs the guarded rollback.
rm -f -- "$fake_host/test-pause-after_state.ready" "$fake_host/test-pause-after_state.resume"
env LGH_INSTALLER_TEST_MODE=I_ACKNOWLEDGE_DISPOSABLE_FAKE_HOST LGH_TEST_ROOT="$fake_host" LGH_TEST_PAUSE_AT=after_state \
  "$bundle_signal/Install" update --yes >"$work/signal-update.log" 2>&1 &
signal_pid=$!
for _ in {1..200}; do
  [[ -e $fake_host/test-pause-after_state.ready ]] && break
  sleep 0.05
done
[[ -e $fake_host/test-pause-after_state.ready ]] || { printf 'signal failpoint was not reached\n' >&2; exit 1; }
kill -TERM "$signal_pid"
if wait "$signal_pid"; then
  printf 'expected signalled update failure\n' >&2
  exit 1
fi
grep -F 'installer interrupted by TERM' "$work/signal-update.log" >/dev/null
assert_recovered

# Wrong host, wrong/public network, and wrong game registry fail before installed state changes.
cp -- "$fake_host/etc/machine-id" "$work/machine-id-good"
printf '22222222222222222222222222222222\n' >"$fake_host/etc/machine-id"
if run_installer "$bundle_three/Install" update --yes >/dev/null 2>&1; then
  printf 'expected wrong-host refusal\n' >&2
  exit 1
fi
cp -- "$work/machine-id-good" "$fake_host/etc/machine-id"
cp -- "$fake_host/network-addresses.json" "$work/network-good.json"
printf '%s\n' '[{"ifname":"lan0","addr_info":[{"family":"inet","scope":"global","local":"203.0.113.10","prefixlen":24}]}]' >"$fake_host/network-addresses.json"
if run_installer "$bundle_three/Install" update --yes >/dev/null 2>&1; then
  printf 'expected public-network refusal\n' >&2
  exit 1
fi
cp -- "$work/network-good.json" "$fake_host/network-addresses.json"
if run_installer "$bundle_wrong_game/Install" update --yes >/dev/null 2>&1; then
  printf 'expected wrong-game refusal\n' >&2
  exit 1
fi
[[ $(jq -r .releaseId "$state") == '0.1.14-2222222222222222' ]]

# Tampered, linked, and locally drifted privileged inputs are rejected.
bundle_tampered="$work/bundle-tampered"
cp -a -- "$bundle_three" "$bundle_tampered"
printf 'tamper\n' >>"$bundle_tampered/payload/runtime/server/dist/src/cli.js"
if run_installer "$bundle_tampered/Install" update --yes >/dev/null 2>&1; then
  printf 'expected checksum-tamper refusal\n' >&2
  exit 1
fi
bundle_linked="$work/bundle-linked"
cp -a -- "$bundle_three" "$bundle_linked"
rm -f -- "$bundle_linked/payload/runtime/server/dist/src/admin-cli.js"
ln -s /etc/passwd "$bundle_linked/payload/runtime/server/dist/src/admin-cli.js"
if run_installer "$bundle_linked/Install" update --yes >/dev/null 2>&1; then
  printf 'expected symlink refusal\n' >&2
  exit 1
fi
cp -- "$fake_host/etc/systemd/system/little-game-hub.service" "$work/app-unit-good"
printf '# local drift\n' >>"$fake_host/etc/systemd/system/little-game-hub.service"
if run_installer "$bundle_three/Install" update --yes >/dev/null 2>&1; then
  printf 'expected owned-unit-drift refusal\n' >&2
  exit 1
fi
cp -- "$work/app-unit-good" "$fake_host/etc/systemd/system/little-game-hub.service"

# Fresh installs reject linked fixed-path ancestors and unrelated runtime/backup collisions.
host_link_opt="$work/host-link-opt"
setup_fake_host "$host_link_opt"
mkdir -p -- "$work/outside-opt"
ln -s "$work/outside-opt" "$host_link_opt/opt"
if run_on_host "$host_link_opt" "$bundle_one/Install" install --yes >/dev/null 2>&1; then
  printf 'expected /opt symlink-ancestor refusal\n' >&2
  exit 1
fi
[[ ! -e $work/outside-opt/little-game-hub ]]

host_link_var="$work/host-link-var"
setup_fake_host "$host_link_var"
mkdir -p -- "$work/outside-var-lib"
ln -s "$work/outside-var-lib" "$host_link_var/var/lib"
if run_on_host "$host_link_var" "$bundle_one/Install" install --yes >/dev/null 2>&1; then
  printf 'expected /var/lib symlink-ancestor refusal\n' >&2
  exit 1
fi
[[ ! -e $work/outside-var-lib/little-game-hub ]]

host_writable_opt="$work/host-writable-opt"
setup_fake_host "$host_writable_opt"
mkdir -p -- "$host_writable_opt/opt"
chmod 0777 "$host_writable_opt/opt"
if run_on_host "$host_writable_opt" "$bundle_one/Install" install --yes >/dev/null 2>&1; then
  printf 'expected writable /opt ancestor refusal\n' >&2
  exit 1
fi
[[ ! -e $host_writable_opt/opt/little-game-hub ]]

host_writable_systemd="$work/host-writable-systemd"
setup_fake_host "$host_writable_systemd"
mkdir -p -- "$host_writable_systemd/etc/systemd"
chmod 0775 "$host_writable_systemd/etc/systemd"
if run_on_host "$host_writable_systemd" "$bundle_one/Install" install --yes >/dev/null 2>&1; then
  printf 'expected writable /etc/systemd ancestor refusal\n' >&2
  exit 1
fi
[[ ! -e $host_writable_systemd/etc/systemd/system/little-game-hub.service ]]

host_socket_collision="$work/host-socket-collision"
setup_fake_host "$host_socket_collision"
mkdir -p -- "$host_socket_collision/run/little-game-hub"
printf 'unrelated socket owner\n' >"$host_socket_collision/run/little-game-hub/unrelated"
if run_on_host "$host_socket_collision" "$bundle_one/Install" install --yes >/dev/null 2>&1; then
  printf 'expected socket-directory collision refusal\n' >&2
  exit 1
fi
[[ $(<"$host_socket_collision/run/little-game-hub/unrelated") == 'unrelated socket owner' ]]

host_backup_collision="$work/host-backup-collision"
setup_fake_host "$host_backup_collision"
mkdir -p -- "$host_backup_collision/var/backups/little-game-hub"
printf 'unrelated backup owner\n' >"$host_backup_collision/var/backups/little-game-hub/unrelated"
if run_on_host "$host_backup_collision" "$bundle_one/Install" install --yes >/dev/null 2>&1; then
  printf 'expected backup-root collision refusal\n' >&2
  exit 1
fi
[[ $(<"$host_backup_collision/var/backups/little-game-hub/unrelated") == 'unrelated backup owner' ]]

host_bad_distro_link="$work/host-bad-distro-link"
setup_fake_host "$host_bad_distro_link"
rm -f -- "$host_bad_distro_link/etc/os-release"
ln -s unrelated.conf "$host_bad_distro_link/etc/os-release"
if run_on_host "$host_bad_distro_link" "$bundle_one/Install" install --yes >/dev/null 2>&1; then
  printf 'expected noncanonical distro-link refusal\n' >&2
  exit 1
fi

# No unrelated file/service name was mutated, and default uninstall preserves data and identities.
[[ $(<"$fake_host/etc/unrelated.conf") == 'unrelated-config-must-survive' ]]
! grep -F 'unrelated' "$fake_host/var/lib/little-game-hub/fake-systemd/actions.log" >/dev/null
rm -f -- "$fake_host/var/lib/little-game-hub/fake-systemd/stop-failure-injected"
if LGH_TEST_FAIL_STOP_ONCE=little-game-hub.service run_installer "$installed" uninstall --yes >/dev/null 2>&1; then
  printf 'expected uninstall stop-verification refusal\n' >&2
  exit 1
fi
[[ $(jq -r .installed "$state") == true ]]
[[ -d $fake_host/opt/little-game-hub && -f $fake_host/etc/systemd/system/little-game-hub.service && -f $installed ]]
run_installer "$installed" uninstall --yes >/dev/null
[[ $(jq -r .installed "$state") == false ]]
[[ -f $fake_host/var/lib/little-game-hub/postgresql/game-state ]]
[[ $(sha256sum "$hash_key" | awk '{print $1}') == "$credential_before" ]]
[[ $(sha256sum "$tls_key" | awk '{print $1}') == "$tls_before" ]]
[[ -f $fake_host/etc/unrelated.conf ]]
[[ -f $fake_host/fake-system-accounts.json ]]

printf 'installer fake-host integration: PASS\n'
