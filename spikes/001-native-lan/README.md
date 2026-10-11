# Native Android LAN TLS connectivity spike

This isolated Phase A spike proves the shape of native Android-to-Linux HTTPS/WSS connectivity. It is not a lobby, a game server, discovery, pairing, or production mobile integration. Nothing here is imported by `mobile/`, and none of the commands starts a LAN listener automatically.

The current verdict is **PARTIAL**: loopback server behavior and an Android APK build are proven, but installed-device/LAN gates require two physical Android devices and a controlled network.

## Security shape

- The Node 24 server uses only built-in modules, TLS 1.2+, fixed HTTPS routes, and a small RFC 6455 text-frame implementation.
- LAN mode accepts only an explicitly assigned RFC1918 IPv4 bind address and a canonical RFC1918 source CIDR containing it. Wildcard, public, loopback, unassigned, cross-range, and port-zero LAN configurations fail before listen.
- Automated tests can use only `127.0.0.1` bound to port zero with the sole allowed source `127.0.0.1/32`.
- `/health`, `/probe`, and `/ws` require the exact configured HTTPS `Origin` plus a 32-byte, 60–900 second admission token in `Authorization: Bearer ...`. Query strings are rejected.
- HTTPS bodies, headers, connections, per-source rates, WebSocket frames/messages, and idle/request times are bounded. Unmasked, fragmented, binary, malformed, and oversized client frames are closed.
- The Android app is a tiny Java app, not a WebView or JavaScript test. Cleartext is disabled. Its dedicated connections authorize only the build-time SHA-256 public-key pin, check certificate validity, explicitly require the configured numeric IP SAN, and retain platform HTTPS endpoint identification for both HTTPS and WSS. There is no permissive hostname verifier, trust-all manager, user-CA override, or TLS fallback.
- The admission token is entered into a masked field, held only in process memory, never built into the APK, and never included in URLs or intentional logs.
- A manual run performs HTTPS health, HTTPS nonce echo, WSS nonce echo, then a new TLS/WebSocket reconnect with another nonce. HTTPS and unconnected WSS sockets are registered before bounded connect/handshake/read work so `onStop` can disconnect/close them immediately. Generation-owned UI callbacks suppress stale results; the next `onStart` starts a fresh sequence when a token remains in memory.

Android cautions that pinning creates certificate-rotation risk. That tradeoff is acceptable only for this short-lived, isolated proof; a production pairing/trust design still needs review. See the official [Android network security configuration](https://developer.android.com/privacy-and-security/security-config), [TLS guidance](https://developer.android.com/privacy-and-security/security-ssl), and [activity lifecycle guidance](https://developer.android.com/guide/components/activities/activity-lifecycle). The server timeout/header controls follow the official [Node HTTP server API](https://nodejs.org/docs/latest-v24.x/api/http.html).

## Automated proof (loopback only)

From the repository root:

```sh
npm run test:lan-spike
```

The tests create short-lived fixtures only under an OS temporary directory, start only `127.0.0.1:0`, and remove the fixture directory. They cover positive HTTPS/WSS nonce evidence plus negative TLS trust, auth, Origin, query credential, source, payload/frame, rate, idle-timeout, key/token permission, expiry, and unsafe-bind cases. A JVM harness directly tests the Android trust/cancellation primitives against a wrong key, a same-key wrong IP SAN, an expired certificate, stale cleanup, and late registration after cancellation.

## Controlled LAN operator runbook

Run these steps only on a controlled private LAN. Replace the example address and subnet with the Linux host's assigned values. Do not add port forwarding, UPnP, a public reverse proxy, a wildcard bind, or a broad firewall rule.

1. Inspect assigned addresses and choose the exact private address/source policy:

   ```sh
   ip -brief -4 address
   export LAN_SPIKE_BIND_IP=192.168.50.10
   export LAN_SPIKE_ALLOW_CIDR=192.168.50.0/24
   export LAN_SPIKE_PORT=8443
   ```

2. Create fresh spike-only certificate material outside the repository. The helper refuses public IPs, in-repo output, and replacement of existing files; it creates a mode-`0700` directory, mode-`0600` key, and seven-day certificate with an IP SAN:

   ```sh
   export LAN_SPIKE_RUNTIME_DIR="$(mktemp -d /tmp/lgh-native-lan.XXXXXX)"
   spikes/001-native-lan/server/generate-cert.sh \
     --out "$LAN_SPIKE_RUNTIME_DIR" \
     --ip "$LAN_SPIKE_BIND_IP"
   ```

3. Derive the non-secret SPKI pin and build the isolated APK while internet access is still available for the checksummed Gradle distribution/tool artifacts:

   ```sh
   export LAN_SPIKE_PUBLIC_PIN="$(
     openssl x509 -in "$LAN_SPIKE_RUNTIME_DIR/server-cert.pem" -pubkey -noout |
       openssl pkey -pubin -outform der 2>/dev/null |
       openssl dgst -sha256 -binary |
       openssl base64 -A
   )"
   cd spikes/001-native-lan/android
   ORG_GRADLE_PROJECT_probeHost="$LAN_SPIKE_BIND_IP" \
   ORG_GRADLE_PROJECT_probePort="$LAN_SPIKE_PORT" \
   ORG_GRADLE_PROJECT_probePinSha256="$LAN_SPIKE_PUBLIC_PIN" \
   ANDROID_HOME=/opt/android-sdk ANDROID_SDK_ROOT=/opt/android-sdk \
     ./gradlew :app:assembleDebug :app:lintDebug --no-daemon
   cd ../../..
   ```

   The ignored APK is `spikes/001-native-lan/android/app/build/outputs/apk/debug/app-debug.apk`. The build rejects public/wildcard hosts and a missing or malformed pin.

4. Create a fresh admission token immediately before testing. Creation is exclusive and does not print its value:

   ```sh
   node spikes/001-native-lan/server/create-token.mjs \
     --out "$LAN_SPIKE_RUNTIME_DIR/token.json" \
     --ttl 600
   ```

5. Start the server explicitly. It will fail if the address is not assigned or any bind/source/key/token rule is unsafe:

   ```sh
   node spikes/001-native-lan/server/probe-server.mjs \
     --mode lan \
     --bind "$LAN_SPIKE_BIND_IP" \
     --allow-subnet "$LAN_SPIKE_ALLOW_CIDR" \
     --port "$LAN_SPIKE_PORT" \
     --cert "$LAN_SPIKE_RUNTIME_DIR/server-cert.pem" \
     --key "$LAN_SPIKE_RUNTIME_DIR/server-key.pem" \
     --token-file "$LAN_SPIKE_RUNTIME_DIR/token.json" \
     --origin https://native-lan-probe.invalid
   ```

   Configure the host firewall separately to admit the selected TCP port only from the intended test interface/subnet. The process-level CIDR check is defense in depth, not a firewall replacement.

6. Confirm both device serials, install the same APK on each explicitly, then securely read the `token` field from the protected local token file and type it into each masked app field. Do not put it in shell history, a URL, screenshots, or shared logs.

   ```sh
   adb devices
   adb -s DEVICE_SERIAL_1 install -r spikes/001-native-lan/android/app/build/outputs/apk/debug/app-debug.apk
   adb -s DEVICE_SERIAL_2 install -r spikes/001-native-lan/android/app/build/outputs/apk/debug/app-debug.apk
   ```

7. On both devices, tap **Run HTTPS + WSS evidence**. Capture the UI showing the four PASS lines and completion. Background each app long enough to invoke `onStop`, return to it, and capture the `LIFECYCLE onStart` line followed by a second complete PASS sequence.

8. Repeat with WAN/internet disconnected while leaving the private Wi-Fi LAN active. From an intended peer, expect success. From a guest/VPN/other-subnet peer, expect rejection before TLS and a redacted `source_denied` server event. Also verify a build pinned to a different test certificate fails TLS rather than connecting.

9. Stop the server. Delete only the newly created runtime token/key/certificate directory after collecting non-secret evidence. No existing credential should be moved, edited, or rotated.

## Evidence checklist and proof boundaries

Record the exact APK SHA-256, server commit, Linux interface/address/CIDR, firewall rule, certificate validity/SPKI fingerprint, device models/OS versions, timestamps, and these outcomes:

- [ ] Client 1 installed APK: HTTPS health/probe and two WSS nonce connections pass.
- [ ] Client 2 installed APK: HTTPS health/probe and two WSS nonce connections pass.
- [ ] Both clients: background/`onStop` then foreground/`onStart` reconnect passes.
- [ ] Allowed LAN peer succeeds; unintended subnet, Origin, auth, and wrong-pin attempts fail.
- [ ] Internet disconnected, private LAN retained: both clients still pass.
- [ ] No listener exists on wildcard, public, VPN, guest, or IPv6 addresses (`ss -ltnp` evidence).
- [ ] Token/key/server logs contain no admission value; token expiry is observed.

Automated loopback server proof does not satisfy any installed-device checkbox. APK assembly/lint proves only that native source compiles. This IPv4-only spike intentionally rejects rather than ambiguously handling IPv6; a later release design must define and test its IPv6 policy.
