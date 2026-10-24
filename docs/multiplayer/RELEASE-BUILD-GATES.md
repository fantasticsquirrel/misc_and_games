# Android and household-LAN release gates

> **Historical recovery checkpoint, not the current release summary.** The proof
> and environment limits below were recorded on October 17, 2026 and are retained
> as dated evidence. For the later viewer/native validation, read the
> [October 18 view-mode verification](VIEW-MODE-VERIFICATION-2026-10-18.md) and
> [current release checklist](RELEASE-CHECKLIST.md). The current server uses
> **protocol 3 and migrations 001–006**, including viewer membership; its
> [Ubuntu host guide](../../deploy/lan-server/desktop/README.md) records the
> prospective runtime pin and remaining real-host/device/security gates.
> The [October 21 runtime refresh](RUNTIME-VERIFICATION-2026-10-21.md) records the
> newer 22.23.4 prospective pin; published prerelease assets remain unchanged.
> The Ubuntu launcher source is preserved at
> [commit b158264b](https://github.com/fantasticsquirrel/misc_and_games/commit/b158264befc307416ab58fbe388ba22a995f6cea).
> These later checks do not establish signed-app or household deployment readiness,
> and do not change the provenance or test results of this historical checkpoint.

Checked on 2026-10-17 against the frozen recovery candidate. This supplements
[the recovery verification record](RECOVERY-VERIFICATION-2026-10-17.md),
[Android distribution instructions](../android-build.md), and
[the operations runbook](OPERATIONS.md). It does not declare a release ready.

## Historical proof and limits (October 17, 2026)

- The recorded recovery candidate passed eight workspace typechecks, 82 mobile
  Jest suites / 1,400 tests, 23 root checks, server compilation and 13 pure server
  tests, 18 native-spike checks, Expo alignment, and Android Hermes/web exports.
  Those counts are from the recovery record, not a claim that this preflight
  repeated every check.
- The template-pin follow-on passes four new configuration regressions and the
  complete root suite, now 27/27 checks, with no lockfile/app-config change.
- Fresh offline Expo autolinking resolves the production `expo-lan-client`
  module and `com.littlegamehub.lanclient.LanClientModule`.
- A fresh, isolated Android prebuild using the exact official SDK-56 template
  below succeeds without installing dependencies or changing the source
  checkout. The copied mobile package manifest stays byte-identical. Generated
  source checks pass for package/version, disabled backups, unrestricted
  orientation, disabled update downloads, removal directives for the five
  blocked sensitive permissions, and local LAN-module autolinking.
- The actual production `ScopedCallRegistry.java` compiles on the available
  Java 21 compiler and passes direct-JVM equivalents of three existing native
  test scenarios: 500 attach/cancel races, bounded cleanup, and expiry plus 100
  eight-contender admission races. This is a subset check, **not** the seven
  Kotlin/JUnit tests, Android API lint, bridge compilation, TLS tests, or an APK.
- No fresh production-module Gradle/JUnit/lint result, new signed APK/AAB,
  installed-device result, or real target-host deployment is claimed here.

The original tracked files were SHA-256 checked before and after the isolated
prebuild/JVM work. The snapshot identifier used for that check is local
`511414d65f7f09e21d17dc2023a4d8f79ccc25f2`; this materialized checkout's synthetic
history is not canonical GitHub release provenance. Bind the eventual artifact
to the separately published/reviewed canonical commit. The recovery changes
were published separately at `e28758eb7d38a3bfd98c858e7ea945e074a1bc13`; the
bounded template pin and this checklist are a follow-on source change.

## Reproducible SDK-56 prebuild

Installed versions are Expo `56.0.23`, Expo CLI `56.1.26`, prebuild-config
`56.0.23`, config-plugins `56.0.16`, and React Native `0.85.3`.

The integrity-verified `expo@56.0.23` archive contains `template.tgz` whose
package metadata identifies `expo-template-bare-minimum@57.0.9`, Expo
`~57.0.7`, and React Native `0.86.0`. Its SHA-256 is
`44e48dafabc8a4c251197530b8f9043f5dbe1b97e4e49c6f5d110c1fc84a9289`.
The installed CLI's default resolver uses that embedded template. This is not
an accidental global/workspace resolution or a modified installed archive.

The official npm `sdk-56` tag resolved to the following exact compatible
template; use the immutable version, not the moving tag:

- Package: `expo-template-bare-minimum@56.0.37`
- Expected versions: Expo `~56.0.23`, React Native `0.85.3`, React `19.2.3`,
  expo-status-bar `~56.0.4`
- [Official npm artifact](https://registry.npmjs.org/expo-template-bare-minimum/-/expo-template-bare-minimum-56.0.37.tgz)
- SHA-256: `30f1f4928084740e60ffe021bcea07caaa1b0dbd0b401bfd6180b57d169bb05d`
- npm integrity: `sha512-UWR3hsV5wIYAvQ8v8KBD0E8UicCPgDIZfRWA4LgR2Esb5ZAxutfamnnILUlw4imMQNgqmZOp79s+f4mzJKUBvA==`

The archive was fetched with `npm pack --ignore-scripts`, independently checked
against its registry integrity, and used for a second offline prebuild. That
run had no dependency-version warning. Both generated Android trees were
byte-identical, including their Gradle `9.3.1` wrapper configuration. Therefore
the embedded-template metadata mismatch is not demonstrated native-source
incompatibility, and it does not justify an SDK upgrade.

Repeat in a fresh disposable checkout, retaining the archive and checksums:

```sh
TEMPLATE_DIR=$(mktemp -d)
npm pack expo-template-bare-minimum@56.0.37 --ignore-scripts \
  --pack-destination "$TEMPLATE_DIR"
printf '%s  %s\n' \
  30f1f4928084740e60ffe021bcea07caaa1b0dbd0b401bfd6180b57d169bb05d \
  "$TEMPLATE_DIR/expo-template-bare-minimum-56.0.37.tgz" | sha256sum -c -
(cd mobile && CI=1 EXPO_OFFLINE=1 EXPO_NO_TELEMETRY=1 \
  npx --no-install expo prebuild --platform android --no-install \
  --template "$TEMPLATE_DIR/expo-template-bare-minimum-56.0.37.tgz")
```

The remaining `userInterfaceStyle` warning concerns the absent `expo-system-ui`
package. Do not silently add a dependency to hide it; check the requested light
appearance on installed devices. Generation alone does not establish rendering.

EAS supports an explicit `prebuildCommand` containing `--template`; the build
engine adds the platform and runs prebuild noninteractively. See the
[official EAS schema reference](https://docs.expo.dev/eas/json/#prebuildcommand).
The pinned EAS CLI's own `@expo/eas-json@21.4.0` schema also accepts this field.
`npm run prebuild:android --workspace mobile` and both existing EAS profiles now
select `expo-template-bare-minimum@56.0.37` explicitly. Root configuration tests
guard matching pins and unchanged identity/version, credentials defaults,
distribution and security settings. This preflight did not invoke EAS or change
provider credentials.

The npm-name template form fetches its archive through Expo CLI; npm's offline
cache alone does not make that command offline. A trial of the exact npm script
with offline environment flags still attempted this fetch and hit the executor's
HTTP proxy timeout. Use the verified local archive command above for an offline
prebuild. One bounded retry using the exact npm script with ordinary online
semantics then passed: its generated Android tree is byte-identical to the
verified local-archive tree, and both copied package/EAS configuration files
remain unchanged. This verifies the actual script as well as the offline
archive route; it does not claim an EAS provider build.

## Native compilation: exact next gate

The current executor has Java 21 and `jdk.compiler`, but lacks the generated
project in the source checkout, a Gradle distribution/cache, Android platform
SDK, Kotlin/JUnit build dependencies, NDK/CMake, and adb. The compiler module is
usable through `/usr/bin/java -m jdk.compiler/com.sun.tools.javac.Main`; its
`--release 17` mode is unavailable here. Use a complete supported JDK for the
Android build rather than treating this partial toolchain as one.

The checked source/template requires Gradle `9.3.1`; the installed React Native
catalog specifies AGP `8.12.0`, Kotlin `2.1.20`, Android compile/target API `36`,
minimum API `24`, build-tools `36.0.0`, and NDK `27.1.12297006`. Provision the
official SDK/toolchain only in an authorized suitable build environment. Follow
the generated project if additional CMake components are requested; do not
accept new SDK licenses or create signing credentials silently.

After the pinned prebuild, run without weakening lint/tests:

```sh
cd mobile/android
./gradlew :expo-lan-client:lintDebug \
  :expo-lan-client:testDebugUnitTest :app:assembleDebug --no-daemon
./gradlew :expo-lan-client:lintRelease :app:lintRelease --no-daemon
```

Retain exact-source build logs, all seven production native JUnit results, lint
reports with reviewed warnings, and the debug APK checksum. Confirm tasks ran
on the intended revision rather than substituting historical outputs. A debug
APK may depend on Metro and is not the distributable offline app. The generated
template also assigns the public template debug key to its local release build
type; `assembleRelease` by itself does not establish release signing.

## Signed artifact and matching server

Before a distribution build, separately approve the provider/budget, use the
existing authorized signing identity, and choose a versionCode above every
previously distributed build after checking provider history. Current source
identity remains `com.fantasticsquirrel.miscandgames`, `0.1.14` / `15`. Do not
invent a signing key, replace the upgrade identity, upload credentials, or
publish an artifact as part of a local test command.

The existing EAS preview profile produces an internal APK; production produces
an AAB. Follow [the existing EAS runbook](../android-build.md) only after its
release authorization and remaining gates are satisfied. Require project,
canonical source SHA, platform, exact build profile/template, versionCode,
provider build ID and stable build page to agree before downloading.

Existing build-tools `35.0.1` outside PATH are usable for artifact inspection in
this executor at
`/workspace/shared/stutter-apk/inspection-tools/build-tools-unpack/android-15`.
They are not the complete API-36 compilation SDK. Once the correct authorized
APK is available:

```sh
BUILD_TOOLS=/path/to/verified/android/build-tools
APK=/path/to/little-game-hub.apk
"$BUILD_TOOLS/aapt" dump badging "$APK"
"$BUILD_TOOLS/aapt" dump xmltree "$APK" AndroidManifest.xml
"$BUILD_TOOLS/apksigner" verify --verbose --print-certs "$APK"
"$BUILD_TOOLS/zipalign" -c -P 16 -v 4 "$APK"
unzip -l "$APK" assets/index.android.bundle
sha256sum "$APK"
```

Verify the merged manifest, expected package/version, one expected signer
matching independently read existing credentials/previous artifact, bundled
Hermes application code, no fixture/development flags or embedded secrets, and
no forbidden permissions/backup/orientation restriction. Require separate
per-ABI ELF alignment/16-KiB runtime checks; ZIP alignment alone is insufficient.

The recovery checkpoint recorded here prepared an unsigned protocol-2 server
candidate with all three production games and migrations 001–005; its historical
checksum/provenance remains in the recovery record. That candidate is superseded
for prospective use by the protocol-3 viewer/server work linked above. Do not use
these historical protocol-2 pairing instructions for the current server. A
checksum is not a publisher signature. A current, matching protocol-3 app and
server must pass their release gates together; a server-only household upgrade
can strand the previous app.

## Service, browser, host and physical-device gates

These need the stated environment/operator capabilities; do not relabel source
or generated-project checks as substitutes.

1. **Disposable PostgreSQL/TLS integration:** run
   `PG16_BIN=/path/to/postgresql-16/bin npm test --workspace server` and
   `npm run test:capture-lifecycle` in a permitted environment with private Unix
   sockets. The current sandbox rejects PostgreSQL socket creation. Preserve the
   existing no-TCP database isolation and do not retry denied escalation routes.
2. **Actual browser app:** run `npm run test:capture-browser` and
   `npm run test:tablet` against the current export with a permitted Chromium.
   The installed Chromium here is blocked by its process-singleton socket;
   switching launch security flags or weakening assertions is not a remedy.
3. **Installer:** an authorized disposable privileged test host must run
   `npm run test:lan-installer`. Separately verify real supported systemd-host
   first install, upgrade, rollback, data/identity preservation, matching
   protocol, private PostgreSQL, and listener/network/firewall boundaries.
4. **Two installed Android devices on the household subnet:** verify current
   signed-app upgrades without uninstalling existing saves, server pairing and
   old-session recovery, protocol mismatch guidance, all-human draw/rematch
   consent, host transfer, stale/double commands, and cross-device private-hand
   projection. Verify LAN play with internet disconnected; reject unexpected
   routed/VPN/guest networks and wrong pin/expired/wrong-SAN certificates.
5. **Native lifecycle/privacy/accessibility:** test rotation, notification shade,
   blur/background, kill/relaunch, explicit Resume, task-switcher snapshots,
   hardware Back, card handoffs and overlays, scroll/pinch, minimum touch sizes,
   large text, keyboard/insets, TalkBack focus, and real two-thumb controls in
   the other games. Retain device/API/build IDs, results, screenshots/logcat and
   timings; no fabricated device proof.
6. **Dependency security:** the recorded npm audit has 47 high affected-package
   records from the two unresolved upstream `braces` / `node-forge` leaves.
   Obtain current compatible remediation and rerun the applicable full matrix;
   see [the dependency release gates](DEPENDENCY-RELEASE-GATES.md).
   No forced Expo downgrade or suppressed
   audit establishes readiness.

Stop release admission until all applicable results are current and accepted.
No Actions run, merge, paid build, signing change, deployment, or publication is
authorized merely by this checklist.
