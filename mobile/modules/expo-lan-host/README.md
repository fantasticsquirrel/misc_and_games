# Android hosting runtime integration

This module is **not a released Android host**. Default builds return
`available: false`; they do not include, download, install, or execute Node. The
prerelease runtime requires explicit enabling and native/device acceptance.
Test compilation and an isolated disposable harness are separate from a product APK.

## Runtime provenance and build gate

Candidate only: fogtape/nodejs-mobile `v24.22.1-0` (prerelease, 2026-10-22).
Upstream Node `v24.22.1` is an official 2026-10-21 security release:
https://nodejs.org/en/blog/release/v24.22.1

- Fork tag object: `421dd797441369a6911989a3d9c3d94a718a4678`
- Materialized commit: `b5bcc8d8e70f055333cd5efc317e3eb55bf0c9a5`
- Recipe commit: `d4aedf536d035bf4eeab7a7a6e18b73d154d0ea5`
- Source tree: `59a1f9b50b39080936dc0e78838b3945da83d8e0`
- Both fork tag/commit are unsigned. Upstream signature does not authenticate fork binaries.
- Candidate full asset: `nodejs-mobile-android-24.22.1-0.zip`, 112853733 bytes
- Publisher SHA-256: `d6fd9f610fe5d81fede8f0d400c5a62723247725a19831835f15abf4f0604250`
- https://github.com/fogtape/nodejs-mobile/releases/tag/v24.22.1-0

Build properties (set only after approval/review):
`lghHostRuntimeReviewed=true`, `lghHostRuntimeRoot=/reviewed/runtime`,
`lghHostBundleRoot=/reviewed/bundle`. There is no automatic downloader.
The runtime root contains `jniLibs/<abi>/libnode.so` for `arm64-v8a`,
`armeabi-v7a`, `x86_64` and `verified-runtime.json`:

```json
{"version":"24.22.1-0","archiveSha256":"d6fd9f610fe5d81fede8f0d400c5a62723247725a19831835f15abf4f0604250","files":{"jniLibs/arm64-v8a/libnode.so":"actual extracted file SHA-256"}}
```

All three actual extracted file hashes are required. The trusted preparation
step must verify the archive and derive this manifest; hand-authoring a matching
manifest is not provenance verification. Gradle checks per-file bytes before
linking. The bundle root contains offline `gamehub-host/main.cjs` and its complete
local dependencies/WASM/data resources. No credentials belong in this bundle.

The module preserves the app minimum of Android API 24. Hosting capability is
gated to API 26+ (foreground-service/notification-channel APIs). JNI uses CMake 3.22.1 and an imported Node shared library; the candidate's
harness uses NDK 27.3.13750724. See the verification boundary below; component compilation is not a full app release build.

## Process/lifecycle

Nonexported `HostService` runs in private `:gamehub_host`; no localhost TCP admin
port exists. The Expo bridge binds using Messenger, checks caller UID, and
correlates bounded requests. Hosting can start only from a focused app Activity.
An explicit notification Stop action stops hosting. Wi-Fi address loss/change,
control failure or timeout terminates only the dedicated host process, never UI.
The service does not auto-restart after force-stop/reboot (`START_NOT_STICKY`).

The native runtime calls `node::Start` only once per process. Source checks prove
reinitializing Node aborts. Normal stop closes the backend listeners/database but
keeps the private control runtime alive while bound. Service destruction ends
the dedicated process; a later start uses a new process. Do not call
`process.exit` from backend code. Node control EOF must close backend resources.

An active-host partial wakelock uses a five-minute timeout renewed every four
minutes, and is released on stop/failure. An actual Wi-Fi `requestNetwork` holds
and monitors the transport, justifying `CHANGE_NETWORK_STATE` for connectedDevice
FGS. No hotspot, Internet relay, boot receiver, storage or location permissions.
Android 17/target 37 requires local-network permission. The native bridge requests
it with Expo permission APIs before start, and rechecks focused Activity after
the answer. Notification permission is also requested on Android 13+; denial
does not falsely block a foreground service, and hosting status explains how to stop
from the app or Android Active apps when the notification is hidden. A foreground
service is not an immunity to user stop, process death, Doze or vendor policy.

## Private wire contract

Node receives `--control-fd=N` (AF_UNIX socketpair endpoint) and
`--data-dir=/app-private/no-backup/path`. Each direction uses unsigned four-byte
big-endian length followed by strict UTF-8 JSON, maximum 65536 bytes.
16 pending UI requests maximum, 30-second native command timeout. No credentials
or payloads are logged.

Request: `{id,op,payload}`. Operations: `status`, `start`, `stop`, `pairing-list`,
`approve`, `reject`, `local-pair`.
The native service maps raw UI names to backend names: `status` → `getStatus`,
`pairing-list` → `listPairingRequests`, `approve` → `approvePairing`,
`reject` → `rejectPairing`, `local-pair` → `issueLocalPairing`.
Response: `{id,ok:true,result}` or `{id,ok:false,error:{code,message}}`.
Raw Expo `request(id,op,payloadJSON)` returns the entire response JSON.

Start UI supplies `{serverName}`. Native adds
`network:{interfaceName,bindAddress,allowedSubnet}` and saved `identity` or null.
Only direct Wi-Fi with RFC1918 IPv4 is supported. Android monitors the chosen
address; server must independently validate its private-network policy.
Status fields: `state` (`stopped|starting|hosting|stopping|error|unavailable`),
`available`, optional `message`, `connection:{host,port,certificatePin}`,
`serverId`, `serverName`.
Approval/rejection payload is the **full exact pairing request snapshot** from
the server, not merely ID/comparison code. Local pair uses `{displayName}`.

Unsolicited persistence event:
`{event:'saveIdentity',id,identity:{version:1,tlsKeyPem,tlsCertPem,credentialHashKeyBase64}}`.
Native AES-GCM encrypts identity using Android Keystore, writes an AtomicFile in
noBackupFilesDir, and only then sends
`{id,op:'identitySaved',payload:{ok:true}}` out of band (even during pending start).
Backend must not listen before this acknowledgment. Persistence failure closes
hosting; key loss/corruption does not silently generate a new identity. Reissue
an address certificate using the same private key to preserve the pairing pin.

## Verification boundary

Verified in isolated development tests:

- `FrameCodecTest`: 3 JVM tests covering fragmented reads, strict UTF-8, length
  limits and truncation.
- Actual service Kotlin compiles against Android API 36. The actual Expo bridge
  also compiles with full Expo-core 56.0.27 source and React Native 0.85.3 APIs,
  without API stubs, in a compile-only project.
- JNI links with NDK 27.3.13750724 for arm64-v8a, armeabi-v7a and x86_64.
  The candidate arm64 library's ELF LOAD alignment is 16 KiB.
- Runtime-gate tests admit exact reviewed inputs and reject a tampered bundle,
  an extra native library and forged runtime hashes.
- The clean, uninstrumented API-26 emulator harness executes the real service,
  pinned Node runtime, encrypted identity acknowledgement, SQLite readiness and
  TLS listener. It verifies start/status/pending-list/stop/restart/stop with the
  same server identity and pin, plus AtomicFile backup recovery. Production
  timeouts are unchanged. A second clean launch also reopens the persisted
  identity/database after the dedicated process ends. An initial cold emulator
  attempt reached the 30-second timeout; its cause was not established, so cold
  startup performance on physical devices is still an acceptance item.

Not established by those checks: full production Expo-plugin/merged-manifest/APK
integration, current Android foreground-service/permission behavior, physical
multi-device Wi-Fi pairing, screen-off/Doze, vendor battery policies, notification
Stop, UI process death and live Wi-Fi changes. A software API-35 emulator could
not boot reliably in the available environment; this is not a passing device
check or proof of an application failure. See `tests/android-host-harness/` for
the reproducible disposable test fixture. Never distribute its package or keys.

For a future explicitly authorized product build, compile the offline bundle with
`node scripts/compile-android-host.mjs --output /absolute/staging-directory`,
set the three reviewed-runtime Gradle properties above, and rerun release
acceptance. This compiler only produces a JS input and manifest, not an APK.
Include the Node runtime's complete matching upstream/bundled-dependency license
notices with distribution. No runtime binary or identity is committed here.
