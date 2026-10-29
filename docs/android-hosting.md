# Android and Ubuntu hosting

Android hosting is an optional host implementation alongside the existing Ubuntu
server. It uses the same protocol, game registry, rules, AI, authorization, room
operations, and public/private projections. It is not a peer-to-peer rules engine.
The Ubuntu deployment retains PostgreSQL and its existing management tools.

## Player flow

Open **Local network → Host on this device** on an Android 8+ device with a
reviewed-runtime-enabled build. All devices must be on the same private IPv4
Wi-Fi network. Start hosting explicitly, then show the public host QR. Guests
scan it, review the identity, enter their name, and request approval. The host
compares the six-digit code and approves that exact request. QR contents are
public connection information, not a permanent bearer credential.

The host may choose **Play or watch on this device**, then use normal room/player
or viewer controls. Hosting does not grant a player additional legal actions or
access to another player's private cards. Ubuntu QR joining remains supported.
Android 7 clients can still join; hosting itself requires Android 8 or newer.

Closing the controls does not stop hosting. Stop hosting explicitly from the app
or ongoing notification. Stopping the host disconnects everyone, but committed
matches remain on that device. Android can still terminate the service, including
through Active apps, force-stop, vendor battery policy, or loss of power. There
is no automatic takeover by another device and no boot-time auto-start.

Wi-Fi loss or an address change stops hosting safely. Restart on the selected
Wi-Fi and scan the new address. The same encrypted host identity retains its TLS
public-key pin; paired clients can recover credentials by verified identity
rather than relying on the old DHCP address. Router guest/AP isolation can still
prevent peers from reaching each other. Internet access is not required.

## Implementation boundary

- `server/src/android-host`: private operator controller, fixed-shape TLS identity
  generation, and bounded socketpair IPC. No LAN operator/admin endpoint.
- `server/src/sqlite`: app-private SQLite WAL/FULL persistence, exclusive client
  transaction leases, exact reviewed query mapping, and identity/database binding.
  Unknown queries fail closed rather than being rewritten heuristically.
- `mobile/modules/expo-lan-host`: a nonexported foreground service in its own
  process, Node JNI runtime, encrypted Android-Keystore identity persistence,
  monitored Wi-Fi selection, and app-private Messenger operator control.
- `mobile/src/hosting`: status/start/stop, QR, request approvals, and normal local
  client joining. The service lifetime is independent of navigation.

The foreground service uses a bounded renewable partial wake lock while hosting.
It requests notification permission where applicable, with an alternative stop
instruction when denied. Android local-network permission is requested when the
OS/target combination requires it. No hotspot, storage, microphone, location,
boot receiver, or internet relay is introduced by this module.

## Development and verification

`npm run test:android-host` compiles isolated TypeScript test inputs and runs the
SQLite/controller/identity/IPC integration tests. It does not build an APK or
installable server. The actual QR encoder is independently decoded in the mobile
Jest suite. Run the ordinary workspace typechecks and mobile/server/Ubuntu
regressions as well. The separate disposable Android harness and its
portable instructions are in `tests/android-host-harness/`; it is never the
Game Hub application package.

The runtime candidate is explicitly pinned; see the module README for provenance,
ABI hashes, and build flags. Default builds do not enable or download it. Shipping
an enabled build requires the exact reviewed runtime plus the offline host bundle
and their notices, followed by native and device acceptance tests. The existence
of source code or a passing desktop test is not proof of Android lifecycle,
battery, permissions, or multi-device Wi-Fi behavior.

An isolated test bundle can be compiled with:

```
node scripts/compile-android-host.mjs --test-output /absolute/test-directory
```

This creates `gamehub-host/main.cjs` and an input/hash manifest. Do not put host
identities, pairing credentials, private data, or generated runtime binaries in
source control. Product APK/server packaging and publication are separate steps.

## Release acceptance checklist

- Compile actual Expo/React Native bridge and native service/JNI for selected ABIs.
- Verify pinned TLS with actual native clients, QR approval, identity persistence,
  private cards/viewer authorization, and saved-match restart.
- Exercise denied permissions, screen-off/Doze, app navigation, UI process death,
  host process death, notification Stop, Wi-Fi loss/change, and start-stop-start.
- Verify Android 7 remains a working client, and hosting is unavailable there.
- Preserve all runtime dependency notices and verify package permissions/signing.
- Test with at least two physical devices; emulation is not a substitute for
  router behavior or vendor battery policy.
