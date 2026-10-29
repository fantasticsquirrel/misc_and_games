# Disposable Android host integration harness

This is **not** the Game Hub APK. It uses a separate test-only package (`com.littlegamehub.lanhosttest`), self-generated seven-day test signing key, and an isolated emulator. Do not distribute its APK or signing files. No dependencies are downloaded by these scripts.

The fixture compiles the real `HostService`, `HostNetwork`, `IdentityVault`, `NodeRuntime`, `FrameCodec`, JNI bridge and supplied authoritative Node host bundle. It tests Android Keystore/AtomicFile recovery from missing/truncated base files with a valid backup, then native hosting start/status/pending-list/stop/restart/stop. It does not exercise the Expo UI bridge, external physical-device pairing, Android 17 permission prompts, battery policy, or host migration. Successful host start requires actual Wi-Fi selection, TLS listener, encrypted identity acknowledgement and SQLite database readiness; an engine-version-only smoke test is insufficient.

## Prerequisites and authorization

Obtain explicit authorization for the candidate unsigned prerelease runtime before installing or running it. Accept the official SDK terms before installing SDK tools. Test compilation/APK creation must also be allowed. An approval for this harness does not authorize publishing a Game Hub APK, release, or server package.

Use official SDK platform 36, build tools 36.0.0, NDK 27.3.13750724, Java 17+, Kotlin compiler/stdlib 2.1.20, Python 3, and a booted isolated x86_64 emulator with private IPv4 Wi-Fi. The pinned candidate is nodejs-mobile Android 24.22.1-0. Its x86_64 binary hash is enforced by the build script. The application Gradle gate separately checks all supported ABIs and the bundle manifest.

Compile the test bundle using `node scripts/compile-android-host.mjs --test-output ABSOLUTE_DIRECTORY` with installed repository dependencies. Set `LGH_HOST_BUNDLE_ROOT` to that directory and `LGH_HOST_RUNTIME_ROOT` to the reviewed runtime staging directory containing `jniLibs/x86_64/libnode.so`. Set `ANDROID_SDK_ROOT`, `KOTLIN_COMPILER_CLASSPATH`, and `KOTLIN_STDLIB_JAR` to installed tooling. Set `TEST_OUTPUT` to a new absolute temporary directory, then run `bash tests/android-host-harness/build-test.sh` from the repository.

Each new output directory creates a new disposable signing key. Use a fresh isolated emulator or, after verifying the package identity, explicitly uninstall only the previous `com.littlegamehub.lanhosttest` fixture before installing a newly signed build. That discards only fixture test data. The runner does not remove apps automatically.

Set `TEST_EMULATOR_SERIAL` to the intended isolated emulator (only `emulator-NNNN` is accepted) and run `bash tests/android-host-harness/run-test.sh`. On process-isolated execution systems, start emulator and adb and run the script within the same bounded command/session. The test runner has a three-minute response observation window; separately bound emulator boot. A boot failure, timeout, or failed host start is not a pass. Inspect the result and filtered logcat. Preserve all production timeouts during acceptance testing.

Rerun after native/controller changes. Physical-device and modern Android foreground-service/lifecycle validation remain separate acceptance gates even if this minimal emulator test passes.
