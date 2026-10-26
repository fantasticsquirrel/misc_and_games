# Four-character household LAN room codes

## Scope and compatibility

New user-created rooms have **four** uppercase characters from
`ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (32 symbols; 1,048,576 possible codes).
Each character uses Node's unbiased cryptographic `randomInt`, independently of
pairing, session/device credentials, and game randomness.

- Existing ten-character rooms are not rewritten, reset, or truncated. The updated
  server/client accept four or ten characters, trim outer whitespace, and fold
  only ASCII lowercase. Internal whitespace, Unicode lookalikes, I/O/0/1, and
  other lengths are rejected. Creation responses remain strictly uppercase.
- The entry field says **4-character code** and explains older ten-character codes.
  It deliberately has no four-character input limit.
- This is **new-client compatibility with existing rooms/older servers**, not
  bidirectional old-app compatibility: a previously shipped ten-only client will
  reject a four-character creation reply. Wire protocol remains 3. When builds
  resume, ship/update the app and server together; do not deploy this server alone
  to an older household app. Existing saved rooms still resume by membership.

## Allocation, retention, and privacy tradeoff

`LobbyService` authenticates first, then tries up to 32 independently generated
candidates in the existing transaction. `INSERT ... ON CONFLICT (code_hash) DO
NOTHING RETURNING id` makes the existing PostgreSQL unique constraint authoritative
for concurrent creators. No preflight existence check or broad SQL-error retry is
used. Non-code constraint/database failures still propagate. A code and its host
membership commit or roll back together; the final session validity check remains.

Room codes are unique **within the household host database**, not globally. Only a
keyed, domain-separated hash is persisted. Active, expired, and closed rows keep
their reservations; there is no automatic reuse or historical-room rewrite. This
avoids redirecting a stale invitation into an unrelated new room. The unchanged
default expiry is eight hours (configured range remains one minute to 24 hours).
A reservation may be reclaimed only if its underlying room is deliberately removed
outside this feature; this change introduces no cleanup or schema migration.

If all 32 candidates collide, creation returns `room-code-unavailable`/503 and the
app explains that creation can be retried. This bounded result does **not** prove
the entire namespace is exhausted. A failed transaction leaves no orphan room or
membership. Rematches have no joinable invitation; their already-expired room hash
now uses `rematch:<cryptographic-room-UUID>` rather than spending a short code.

Four characters are a **20-bit admission hint**, not a strong private credential.
An already-paired household device has a materially easier time guessing an invite
than with the old 50-bit code. Joining still requires a valid paired-device session;
the private-LAN source boundary and existing source-wide 120-requests/minute default
rate limit remain. These controls do not make a short code unguessable or replace
trust in paired household devices. Pairing/device/session secrets remain 32 bytes;
room codes grant no identity, host role, seat, action authority, or private hand.
Viewer roles, membership/capacity checks, and private projections are unchanged.

## Source-only verification

No app/server/host artifact build, export, live-database modification, push, merge,
package installation, or release was performed for this change.

```sh
# In-memory TypeScript only; shared package exports select source, not dist.
node --conditions=react-native --loader ./qa/room-code-source-loader.mjs --test \
  server/test/room-codes.test.ts server/test/map-compatibility.test.ts \
  server/test/viewer-authorization.test.ts server/test/capture-turn-progression.test.ts \
  server/test/adapters.test.ts

npm run typecheck
npm test --workspace mobile -- --runInBand
npm test --workspace mobile -- --runInBand \
  src/multiplayer/viewerClient.test.ts src/multiplayer/LocalNetworkScreen.test.tsx
git diff --check
```

- Focused server source checks: **66 tests passed**, including 19 room-code checks.
  Coverage includes exact length/alphabet/bounds, deterministic random fixtures,
  no `Math.random`, unchanged credential strength and real identity-service gates,
  hashed storage, TTL, reserved active/expired/closed codes, a concurrent unique-
  constraint model, bounded failure, noncollision errors, auth rollback, host-local
  scope, four/ten normalization and expiry, read-only admission, private hands/events,
  and source guards for the existing limiter/LAN/bearer boundary.
- Full mobile/shared-source run during combined LAN work: **113 suites / 1,936
  tests passed**. The shared checkout also included the separate public-QR parser
  work; this is not completion evidence for its later approval/host flow.
- Final room-specific UI/client rerun after the allocation-message fix: **2 suites /
  86 tests passed**, including create/join/watch, old-server replies, code visibility,
  nonhost rejection, untruncated old inputs, malformed codes, and retry after bounded
  failure without a new pairing or phantom room.
- `npm run typecheck`: all workspaces passed with `--noEmit`; `git diff --check`
  passed. Re-run aggregate checks after the parallel approval-flow integration
  stabilizes; these results do not certify subsequent unrelated edits.

`server/test/room-codes.integration.test.ts` adds **three real-PostgreSQL cases** for
concurrent reservations, expiry/retention/bounded failure, and old-code/identity
compatibility. They are **written and typechecked, not executed** under the build
hold: the standard PostgreSQL runner builds the server/packages first. The executed
transaction model is not proof of real PostgreSQL lock scheduling or deployment.
Browser/native-device and later paired app/server integration gates also remain
unrun/on hold. Independent source review found no blocking security/concurrency
issue; its actionable allocation-message finding was fixed and retested.
