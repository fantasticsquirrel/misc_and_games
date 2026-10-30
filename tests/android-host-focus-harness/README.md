# Android hosting modal-focus regression

Disposable emulator-only fixture; it is not the Game Hub app.

The actual `HostActivityGate.kt` source is compiled into this fixture alongside
AndroidX Lifecycle 2.6.2. Its Activity implements `LifecycleOwner` with a real
`LifecycleRegistry` advanced from Android Activity lifecycle callbacks. A native
`Dialog` models the separate window used by React Native `Modal`.

Assertions:

1. The initial Activity owns window focus.
2. Showing the Dialog transfers window focus from the Activity while its
   lifecycle remains `RESUMED`.
3. The old `Activity.hasWindowFocus()` host-start guard rejects this valid UI.
4. The actual production `HostActivityGate.canStart` accepts it.
5. Navigating Home pauses/stops the Activity and the production gate rejects it.
6. Finishing/destroying the Activity remains rejected.

This proves the window-focus regression and tests the replacement gate. It does
not run the React Native/Expo request bridge, permission prompts, server process,
LAN pairing, or modern-Android foreground-service rules. Those require separate
integration/device testing.

Build with an approved Android SDK, Java 17+, Kotlin 2.1.20 compiler, AndroidX
Lifecycle/arch-core runtime jars, and the production gate path. Supply the
explicit variables documented at the top of `build-test.sh`. Use only an isolated
emulator, then run `run-test.sh`. The script rejects physical-device serials.
A temporary test signing key is generated solely for this disposable test APK.
