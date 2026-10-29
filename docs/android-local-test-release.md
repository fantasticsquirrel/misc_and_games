# Reproduce the local Game Hub test APK

Use a clean separate copy of the exact release source commit. Keep the main source
identity unchanged. Install the lockfile dependencies with `npm ci`, and select
the reviewed Android SDK, NDK, JDK and pinned Expo template. The test channel has
package `com.fantasticsquirrel.gamehubtest`; it is distinct from the production
package. Increment its versionCode for every distributed build.

For test.6 (versionCode 6), run the source script against the separate copy:

```sh
node scripts/prepare-test-apk.mjs --workspace /absolute/path/to/source-copy \
  --version 0.1.14-test.6 --version-code 6
```

Save its JSON output with the build evidence. It changes only four `mobile/app.json`
fields: display name to `Game Hub Test`, version to `0.1.14-test.6`, Android package
to `com.fantasticsquirrel.gamehubtest`, and versionCode to `6`. All other app
settings remain unchanged. Record the base source commit and complete input
hashes alongside that overlay.

Run the pinned prebuild from the copy's mobile directory:

```sh
EXPO_NO_TELEMETRY=1 CI=1 npm run prebuild:android
```

The pinned `expo-template-bare-minimum@56.0.37` public test keystore must have
SHA-256 certificate fingerprint
`fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c`.
Verify this before signing; do not generate a substitute key. This publicly
available test key is not suitable for a production/security-sensitive release.
Never commit signing materials.

To include Android hosting, follow
`mobile/modules/expo-lan-host/README.md`: validate the pinned runtime archive,
prepare the verified runtime manifest, and compile the exact source's offline
host bundle. Pass `lghHostRuntimeReviewed=true`, `lghHostRuntimeRoot`, and
`lghHostBundleRoot` to Gradle. Use `reactNativeArchitectures=arm64-v8a` for the
ARM64 test APK. The runtime gate still verifies all three candidate library
hashes, while compiling only the requested supported ABI.

For this release, use JDK 21 to launch Gradle and a locally installed JDK 17
for the React Native Gradle plugin toolchain (set `org.gradle.java.installations.paths`
to that JDK and `org.gradle.java.installations.auto-download=false`), Android SDK/API 36, Build Tools 36.0.0 plus 35.0.0 (an upstream native module requests 35),
CMake 3.22.1, Gradle 9.3.1 and NDK **27.3.13750724 (r27d)**. In the
generated Android root `build.gradle`, set `ext.ndkVersion = "27.3.13750724"`
before applying `expo-root-project`; this overrides the template default and
keeps the bundled toolchain notices accurate. For resource-limited builds, use
Gradle workers 1, in-process Kotlin, and `extraPackagerArgs = ["--max-workers", "1"]`
in the generated app `react` block. Record these generated-build settings with
the identity overlay; they do not alter canonical application source.

Build the nondebuggable release variant, run release lint and native unit tests,
then inspect the final merged manifest and APK. Require the exact package,
versionCode, signer and both app/host bundles. Check backup is disabled, cleartext
traffic is disabled, camera is optional, and only documented hosting permissions
were added. Verify 16-KiB ELF and ZIP alignment, SHA-256 and file size. APK
compilation is not a substitute for physical-device lifecycle/network testing.
