# Android builds

## Standalone Kart Racer

Kart Racer is a separate Godot app, not an Expo build or a Hub upgrade. The supported
source and **Android Realtime Trial** preset are documented in
the standalone [`fantasticsquirrel/kart-racer`](https://github.com/fantasticsquirrel/kart-racer)
repository. Preserve the exact
user-tested vc6 APK; source cleanup does not approve a replacement. A future APK
needs a new versionCode and exact-byte verification/review. The provider-authority
and conservative 16-KiB native gates remain open. Historical v3/V5 verifiers and
approvals cannot certify the cleaned realtime resource inventory.

The following commands apply only to **Little Game Hub**.

## App identity

- Package: `com.fantasticsquirrel.miscandgames`
- Display name: Little Game Hub
- Current version: `0.1.14`, Android versionCode `15` (initial test APK was `0.1.0` / `1`)
- Expo: `@cabbageman2/misc-and-games`
- Project ID: `da0a47de-b432-43b9-8f69-5facc501f9ac`
- Dashboard: https://expo.dev/accounts/cabbageman2/projects/misc-and-games
- Pinned provider CLI: `eas-cli@21.4.0`

Signing credentials are stored with EAS for this app, separate from sibling applications. Never commit a keystore, token, credentials.json or a password. The `.gitignore` excludes the standard local secret/build files.

## Pinned native prebuild

Run `npm run prebuild:android --workspace mobile` from the repository root to generate the ignored Android project without installing dependencies. The script and both EAS profiles explicitly select `expo-template-bare-minimum@56.0.37`, which matches the current Expo 56 / React Native 0.85 dependencies. This pins template selection without changing app versions, dependencies, signing, or distribution settings. EAS adds the platform and runs prebuild in its noninteractive build environment. Both paths retain `--no-install`.

The [release-build checklist](multiplayer/RELEASE-BUILD-GATES.md) records the template's verified integrity and exact current proof. A successful prebuild or JavaScript export is not Android compilation, signed-APK provenance, or installed-device proof.

## Preview APK

Run the full README gates and use a clean, reviewed source revision. From `mobile/`, with your authorized EAS identity available:

```sh
npx --yes eas-cli@21.4.0 whoami
npx --yes eas-cli@21.4.0 project:info
npx --yes eas-cli@21.4.0 config --platform android --profile preview --json
npx --yes eas-cli@21.4.0 build --platform android --profile preview --non-interactive --freeze-credentials --wait
```

Install the exact CLI token-free before injecting a protected robot token into its executable. Do not pass secrets as CLI arguments or include them in logs. Configure credentials interactively first for a new account/project; `--freeze-credentials` prevents unexpected signing changes during the actual build.

The `preview` profile explicitly uses internal distribution, the preview environment and APK output. It is suitable for private tablet testing. `production` builds an AAB, but Play Store publication is outside this project’s initial scope. Increment Android versionCode for the next distributed version; preserve the signing key so Android can upgrade in place. Do not merge main or publish a release without owner approval.

## Verify every artifact

Bind the provider result to project, Android platform, source SHA, profile, internal distribution, version and versionCode **before downloading**. Keep the returned artifact URL private; share the stable EAS build page instead. Then verify:

```sh
aapt dump badging little-game-hub.apk
apksigner verify --verbose --print-certs little-game-hub.apk
zipalign -c -P 16 -v 4 little-game-hub.apk
sha256sum little-game-hub.apk
```

Require exact package/version matches, one expected signer whose SHA-256 matches an independent EAS credentials readback, and a bundled `assets/index.android.bundle`. Record size, checksum, source commit and provider build ID. Inspect the manifest to confirm the activity is not portrait-locked, backup is disabled, and camera/microphone/storage-overlay permissions are absent.

Finally use an available Android tablet/emulator:

```sh
adb install -r little-game-hub.apk
adb shell monkey -p com.fantasticsquirrel.miscandgames 1
```

Exercise both orientations, offline launch, 2048 ghost-free slide/merge/save/relaunch/reset, cross-shaped D-pad placement, Snake Classic/Power Run/Survival/Rival, each pickup including its 30-step on-board lifetime, warning→obstacle→expiry, rival race/draw/loss, food/pause/background/restart, Breakout Classic/Arcade concealed randomized power locations and reveal-on-break, drag/launch/guide/armor/blast-chain/combo/catch each power-up/pause/background/level-clear/loss, and Polygon Panic's real simultaneous Move/Aim sticks, one-thumb release, 50%-larger logical arena at the same displayed size, all ten enemy-dropped 5–10-second weapons (Trident, Rapid fire, Seeker, Rocket, Spin laser, Piercer, Nova, Arc, Orbital and Scatter), added Hex/Dart/Orbit/Bastion enemy varieties, safe top-right Pause, reliable modal Back/Resume/Restart/Settings/How-to/Exit, background pause/no-auto-resume, left-handed layout, high contrast, hardware Back, and large text/TalkBack. Record crashes/logcat and native screenshots. No connected device was available during initial development; browser screenshots and unit tests do **not** establish installed-device behavior.
