# Reusable server QR and explicit guest approval

Source review date: 2026-10-26. This is an implementation/verification record, not
physical-phone, Ubuntu deployment, or production release clearance.

## Contract and preserved boundaries

- `LGHSERVER1:` is a strict public data envelope: canonical private numeric IPv4,
  HTTPS port, canonical SPKI SHA-256 pin, and the pin-derived server ID. It is not
  a URL, Wi-Fi configuration, room code, or bearer credential. Android scanning
  requires an explicit review; the existing server identity and TLS/IP-SAN gates
  precede credential access. Saved trusted pairings continue to resume.
- An unpaired guest explicitly submits a normalized name and device label. The
  server returns an unpredictable, request-scoped proof plus a six-digit human
  comparison code. Proofs stay out of QR exports, UI snapshots, URLs, persistent
  app storage, and diagnostics. Only keyed proof hashes are stored server-side.
- Local host listing and approve/deny use the existing full `auth_admin` helper,
  not a LAN admin endpoint and not the retained Devices/one-time-code grant.
  Every decision atomically matches the full immutable displayed request row.
  The operator must compare the six digits on the actual guest phone; names alone
  are not identity. Approval alone issues no gameplay credential. Only a
  proof-bearing, approved, unexpired request can complete, once.
- Creation is separately rate-limited and serialized for a maximum of 64 stored
  live/grace rows and four per source. Terminal rows count against these limits.
  Requests expire after five minutes. Completed mappings have a five-minute
  cancellation-only grace, after which bounded cleanup removes the mapping.
  No claim or status access is extended by this grace. Cancellation revokes only
  the device/session issued by that request, including a completion race.
- App cancellation is not a promise of server revocation when unreachable.
  Conditional serialized vault cleanup removes only the abandoned credential,
  not a newer pairing. Storage-cleanup failures require explicit warning and
  fail-closed handling for known abandoned credentials in the running client.
- Existing five-minute, single-use `LGHPAIR1` pairing and protocol-3 trust gates
  remain. Four-character room codes are still separate, authenticated room
  admission; legacy ten-character saved rooms remain accepted.

## Host integration and compatibility

The prior Cairo fix is included (`python3-gi-cairo`, plus guarded manual fallback).
Its reviewed source was brought forward from local commit
`18ac197d6ba41b2017d1bba5402013d9fc7b0a36` in `host-qr-cairo-fix`, along with
that checkout's separately authorized narrow Devices/pairing approval changes.
The prior explicitly authorized `device-admin` wrapper remains restricted exactly
to `pair` and `devices`. Its retained polkit approval does not cover guest request
listing, approval, denial, or other management actions.

Public print export is an explicit SVG save after a fresh validated public-status
read. The print is reusable only while IP, port, key and certificate validity
remain compatible. No hostname/mDNS support, DHCP/router change, TLS reset, or
permanent pairing password was added.

Normal fresh/update packaging uses `007_pairing_requests.sql`. Historical
interrupted test.2/test.4 repair retains the original exact-six-migration guard;
the seven-migration candidate refuses that repair before mutation with guidance
to use the reviewed six-migration repair release first, then normal update.

## Verification

- Source server security/regression selection: **80 tests passed** (14 new
  request tests, plus short/legacy room-code, map, viewer, turn, and adapter tests).
- Final server no-emit TypeScript check passed with a bounded 2 GiB V8 heap.
  An overlapping earlier check was OS-killed; it was rerun successfully alone.
- Disposable PostgreSQL 16 **single-user, no-socket** validation passed all seven
  actual migrations and assertions for ledger, no preapproval devices, completed
  mapping constraints, comparison uniqueness, expiry query syntax, approved
  identity creation, cancellation grace, scoped revocation, and bounded cleanup.
  The temporary cluster was deleted. This is not concurrent/TLS integration proof.
- Host focused source checks passed: approval 13, scoped device authorization 11,
  public status 11, GUI 33, legacy QR 8, packaging/source metadata 20. Both public
  and one-time synthetic QR matrices were independently decoded with the existing
  local `qrcode`/`zxingcpp` test dependencies; no live credential was generated.
- Final mobile/client functional source passed **115 suites / 1,973 tests**, with
  **8 focused suites / 127 tests** covering QR compatibility, guest approval,
  cancellation/expiry, delayed and failed vault cleanup, identity isolation, and
  manual-pair overlap. Client and mobile no-emit checks passed. Mobile required a
  bounded 2 GiB V8 heap; larger/default overlapping runs had been OS-killed and
  were not counted as passes. After the subsequent remediation-wording-only
  adjustment, **3 affected suites / 53 tests passed**, with no behavior changes.

Seven new PostgreSQL/TLS integration tests are present in
`server/test/pairing-requests.integration.test.ts`, including concurrent claims,
source/global limits, request substitution, cancellation races, expiry/grace and
HTTP route boundaries. They require the isolated full test harness and were not
executed by the source-only/single-user validation above. Native GTK interaction,
real polkit retention/expiry, signed APK scan/pairing, physical Ubuntu lifecycle,
and real LAN/reboot/update behavior remain separate build/deployment gates.

An earlier broad host unit selection also built disposable synthetic fixture
packages (not a real app/runtime release); their temporary directories were
cleaned. No actual APK/host release was rebuilt or published as part of these
source checks. Later build/publication authorization is owned by the release
gate and must use the exact reviewed frozen source.
