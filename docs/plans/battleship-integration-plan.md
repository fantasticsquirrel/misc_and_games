# Battleship integration — implementation-ready plan

**Status:** implementation authorized 2026-11-08; in progress on `feature/battleship-integration`. Scope: Classic + Quick Fleet, local/computer/pass-and-play, Ubuntu/PostgreSQL and Android/SQLite LAN. Other variants remain future proposals. Historical planning evidence below is retained as dated context. See [implementation evidence](../battleship-implementation-evidence.md).
**Prepared:** 2026-11-07, Europe/Berlin.
**Project:** [fantasticsquirrel/misc_and_games](https://github.com/fantasticsquirrel/misc_and_games), product name **Little Game Hub**. This is **not** the separate OpenClaw Hub project.
**Deliverable:** a native Expo/React Native game using the existing library, offline saves, shared rules, LAN client and both existing host implementations.

## 1. Evidence boundary and repository identity

Read-only inspection found `/opt/misc_and_games`, origin `git@github.com:fantasticsquirrel/misc_and_games.git`, branch `main`, HEAD `5cea6e6e49d155eda0619ce1f9cfbd7460b0fde4`. The only reported worktree change was untracked `.hermes/`; preserve it. Local `origin/main` was stale at `7f108eb715abba0e1dd1743dcef6a66952502ec0`, so `status` saying “behind 2” was misleading about live GitHub.

**Live remote main:** `bb7f437f921137bae51f122ee5853162efb706e2`, verified with `git ls-remote`. GitHub compare reported 77 commits ahead of local HEAD. No fetch, checkout, branch change or repository write was performed. Current-main source was inspected read-only through pinned GitHub Contents/tree APIs. In particular, the current project has **Android SQLite hosting**, absent from the old checkout: a PostgreSQL-only plan would be incomplete. Implementation must begin from a fresh authorized checkout of then-current main and reconcile subsequent drift; do not build this against the stale local tree.

Memory search was performed with several project-name queries; recall was low-confidence and mostly historical OpenClaw extraction references. Bounded `memory_get` of `memory/2026-10-12.md:180–201` established historical multiplayer/installer context only, **not** current repository identity. Live filesystem and remote evidence above supersede it. No recall service warning was returned. No raw session transcripts were read.

Applied planning guidance: `authoritative-turn-based-server-validation` and `multiplayer-client-reconciliation`, including computer-player and lifecycle references; current repository `docs/board-game-design-guide.md` and `docs/adding-a-game.md`. This plan does not claim new test, build, CI, installed-device or deployment results. Historical release documents contain older outstanding gates and are not current audit results.

Task tracking uses the documented `scripts/register_spawn.py` interface in the OpenClaw workspace, with generic tracking ID `battleship-plan-20261107` and session `agent:main:subagent:74d19af5-80b1-4673-bf1f-35fac4a08829`. This is explicitly a synthetic tracking key, not a claimed execution run ID. No automation was installed.

### Verified existing integration map

Paths are relative to the repository. Line anchors below refer to pinned remote main where stated; local findings were checked against corresponding current remote contracts for critical drift. [Pinned source root](https://github.com/fantasticsquirrel/misc_and_games/tree/bb7f437f921137bae51f122ee5853162efb706e2).

| Existing path / symbol | Evidence and required integration |
| --- | --- |
| `mobile/src/games/types.ts` — UI `GameModule`, `GameProps` | UI module requires screen, preview, session codec; this is not the rules module interface. |
| `mobile/src/games/registry.ts:18–25` | Seven current entries: 2048, Snake, Breakout, Polygon Panic, Chess, Checkers, Capture. Add `battleship`, `showBest:false`; no invented score. |
| `mobile/src/App.tsx`, `mobile/src/games/libraryResume.ts:7–13` | Shell/library derives entries and save detection; generic codec path covers new games. Avoid a Battleship-specific App branch. |
| `mobile/src/components/board-games/BoardMatchSetup.tsx`, `BoardGameDialog.tsx`, `BoardGameLayout.tsx`, `Board.tsx` | Current Chess imports shared Play options, match setup, dialog and layout. Reuse intent chooser and controls; inspect grid assumptions before reusing an 8×8 renderer. |
| `mobile/src/games/session.ts`, `useGameSession.ts`, `mobile/src/storage/store.ts:22,143,254` | Versioned per-game codec; storage v5 under `little-game-hub:v1`; generic session envelope preserved independently. No global store version bump needed just to add a game. |
| `mobile/src/games/capture-globe/Screen.tsx`, `session.ts` | Reference private pass-and-play handoff, immediate checkpointing and held AI restoration. Do not import Capture-specific rules/components into Battleship. |
| `packages/game-core/src/index.ts` | Pure `GameModule`: create/validate/serialize/phase/actions/apply/project/outcome; multiple eligible/pending actors already represented; injected random/context. |
| `packages/game-capture-globe/package.json` | Conditional source exports for Metro/browser and compiled NodeNext exports; suitable new-package template with explicit `.js` internal imports. |
| `server/src/modules.ts:19–104` | Rules registry, optional computer/resignation hooks; currently three hosted games. Add module and manifest. |
| `server/src/lobby.ts` | Generic room settings, 2-seat bounds via manifest, computer seats gated by `computer-seats`, create/start validation. Host role is not fleet access. |
| `server/src/coordinator.ts:306–399` | Durable action receipts, projection, bot advancement. **Still chooses `phase.eligibleActors[0]`** for bots/`computerTurn`; Capture-specific 4-action wire cap exists. Multiple-actor setup needs explicit treatment. |
| `packages/protocol/src/index.ts` | Protocol 3, generic `game.action`, expected revision and command ID; 16KiB command / 256 JSON-value / 64-key / depth-12 limits. Module action discriminator accepts identifier syntax, not dotted names. |
| `packages/multiplayer-client/src/index.ts:21–27,336–358,471` | Hardcoded supported manifests; game projection dispatch falls through to Capture; pending-command maps are in memory. Add explicit Battleship projection validation and journal if process-death command certainty is required as below. |
| `mobile/src/multiplayer/LocalNetworkScreen.tsx:45,110,179–198` | Current host/join/resume and Android-host navigation; title ternary still defaults to Capture; create settings and add-computer controls currently special-case Capture. Generalize narrowly using supported-game metadata/capabilities. |
| `mobile/src/multiplayer/RemoteMatch.tsx` | Existing renderer dispatch and lifecycle chrome; add explicit Battleship renderer, never fall through to square Chess/Checkers or Capture. |
| `mobile/src/multiplayer/transport.ts`, `credentials.ts`, `useMultiplayer.ts` | Reuse trusted transport, credential vault, connection ownership and AppState handling; no separate Battleship socket/auth scheme. |
| `server/migrations/001_phase_b.sql` through `007_pairing_requests.sql` (current remote) | Generic game settings/state JSONB, match events, actor-scoped receipts, lifecycle/AI/viewer/pairing schema. New game alone needs no SQL migration. |
| `server/src/sqlite/{pool,schema,statements}.ts`, `README.md:3–13` | Android uses SQLite WAL/FULL, exclusive transaction lease, exact SQL catalogue, versioned schema; PostgreSQL migration files are not applied here. Any new shared SQL requires explicit SQLite mapping/test. |
| `server/src/android-host/{entry,controller,control,identity}.ts` | Same coordinator/registry over Android host store; host UI/service is separate from player identity. |
| `mobile/src/hosting/HostPanel.tsx`, `client.ts`; `mobile/modules/expo-lan-host/` | Existing Android service/QR/approval flow. Preserve trust, foreground notification, Wi-Fi and stop semantics. |
| `scripts/compile-android-host.mjs:13–18` | Hardcoded game source alias list; add new package to actual embedded-host bundle. Target node24; manifest records 24.22.1. |
| `deploy/lan-server/assemble-runtime.mjs:26–30`, `make-bundle.sh`, `make-deb.py` | Ubuntu internal-package allowlist and package closure; update registry/manifest assertions and installer fixtures, not just TypeScript imports. |
| `mobile/metro.config.js`, `mobile/jest.config.cjs` | Metro `.js`→TS relative remapping is scoped to Capture today; extend precisely to Battleship. Jest roots include packages and already maps relative `.js`. |
| `server/scripts/run-postgres-tests.mjs:72–74` | Standalone harness explicitly builds client and Capture before server; include new package so focused server tests work on a clean tree. |
| `package.json:16–29`, `.github/workflows/ci.yml` | Current root test builds workspaces, runs root/Ubuntu/native-LAN/server/mobile suites. CI Node 22.22.0, PostgreSQL16/OpenSSL and Java17; Android-host test has a separate script/runtime requirement. |
| `server/test/{adapters,app-client.integration,viewer-membership.integration,sqlite-adapter,android-host.integration}.test.ts`; `mobile/src/multiplayer/clientRecovery.test.ts` | Existing test patterns, not evidence that Battleship already passes. |

## 2. Recommended scope and explicit product defaults

**First releasable slice:** Classic Battleship, **two seats**, offline human-v-computer, offline private pass-and-play, and LAN play on **Ubuntu and Android hosts**. Support existing approved spectators with a strictly public shot-only view. Offer five bounded AI policies to match existing board games, without claiming measured strength ordering until tested. No online matchmaking, accounts, chat, fleets as downloadable code, timers, ranked ratings, undo, drag-only setup or branded commercial artwork.

**Next low-risk addition:** Quick Fleet as a curated preset. Then Salvo. Sonar and simultaneous locked shots are later opt-in experimental presets after privacy, UX and balance evidence. Do not initially expose arbitrary combinations or free-form board/fleet editors.

Defaults below are concrete proposed decisions, **not decisions already made by Jon**. Changes before implementation are cheap; approved rules must be pinned before release. Use original nautical graphics and plain rules wording; separately review naming/trademark/distribution requirements if public commercial branding is intended.

## 3. Classic rules and state invariants

- Grid 10×10. UI A–J / 1–10; wire coordinates `{row,col}` zero-based integers.
- Fleet: carrier 5, battleship 4, cruiser 3, submarine 3, destroyer 2. Distinct fixed ship IDs distinguish the two length-3 ships. Exactly one of each, 17 occupied cells.
- Ships are straight contiguous horizontal or vertical, entirely in bounds, never overlap. **Touching, including diagonally, is allowed.** Do not mark cells around a sunk ship as water. No moving ships after commitment.
- Each player privately places all ships, with tap-select/tap-place, Rotate, Remove and Randomize. Randomize drafts locally; submit full validated fleet once with **Ready**. Empty/partial drafts remain local; opponent sees only readiness. Ready is irrevocable for that match, not a toggle revealing iterative placement changes.
- Both seats may commit during setup. Once both committed, combat begins. Fresh match uses trusted random selection of starting seat; store the chosen result, not a user-controlled seed. Starting seat is not shown until fleets locked. Offline/test randomness injected separately.
- One untried target per turn; hit or miss always passes the turn. Announce hit/miss, and on completion of a ship announce sunk ship ID/type/length and its hit cells. Ordinary hits do **not** identify which ship was struck.
- Win immediately when opponent has no unhit ship cells. Classic cannot naturally draw; mutual draw lifecycle agreement remains available for two human participants. No extra shot for a hit; no undo or repeat shot. Invalid commands never consume a turn.
- No automatic disconnect loss or turn timer. Explicit resignation completes the match even in setup. Never reveal remaining opposing fleet on resignation, draw or normal completion in initial release; a later mutual postgame reveal is a separate feature.

**Deep validation:** exact settings/placement/action keys; seat identities unique and count exactly two; finite integer coordinates; bounded IDs; immutable legal fleet inventory; readiness agrees with stored committed placement; no precombat shots; each shooter's targets unique; hit/miss/sunk records recompute against canonical fleets; sunk ships have every cell hit; turns/rounds/next actor/phase/outcome coherent; turn counters bounded; setup cannot contain terminal outcome; completed rules state cannot be labeled active by creation. Future schema/rules versions reject rather than reset. Deserialize into independently owned objects, not caller-owned references. Client projection validation is a separate function and must never reconstruct or require the opponent's fleet.

## 4. Proposed files and contracts — not existing code

Create workspace `packages/game-battleship/` (`package.json`, `tsconfig.json`, `tsconfig.build.json`) and:

- `src/types.ts`: settings, placements, canonical/private/public types and discriminated actions/events.
- `src/rules.ts`: curated preset normalization, inventory and placement validation.
- `src/engine.ts`: immutable create/apply/phase/outcome and cross-field state validation.
- `src/projection.ts`: actor/spectator projection, event filtering, public-view validator and AI-view builder.
- `src/ai.ts`: legal placement generator and five player-view-only policies with bounded work.
- `src/module.ts`: authoritative `GameModule` plus registered computer/resignation hooks.
- `src/index.ts`: portable API exports; matching focused `*.test.ts` throughout.

Proposed manifest: `gameId:'battleship.naval.v1'`, `moduleVersion:'1.0.0'`, `rulesVersion:'naval-1'`, `stateSchemaVersion:'1'`, player count `{min:2,max:2}`, spectator policy `allowed`; capabilities `battleship-grid-v1`, `private-fleets`, `computer-seats`, `module-resignation`. Add variant capability tokens only when both app/server implement them. This single game ID supports explicitly normalized presets; never silently accept unsupported rules. Existing wire protocol 3 can carry baseline actions without an envelope change; if later changing protocol semantics, version and negotiate explicitly.

Proposed settings snapshot:

```
{ preset: 'classic' | 'quick-fleet' | 'salvo' | 'sonar' | 'simultaneous',
  rulesVersion: 'naval-1' }
```

Only shipped preset names accepted. Board/fleet/action mode/scan charges derive from versioned preset rules, and normalized effective rules are stored in canonical state. Clients cannot send an authoritative seed, start player, hidden fleet for another actor or a replacement game state. Room creation validates settings before start and reports useful unsupported-preset errors.

Proposed canonical state includes seats, normalized rules, phase (`setup|combat|round-lock|completed`), fleets/readiness by actor, resolved shots by actor, first actor/turn index or round number, private scan records/remaining charges, private locked round intentions when enabled, and outcome. Do not persist UI selection, clocks, closures, auth or animation state. Prefer history sufficient to recompute aggregates without an unbounded duplicated board log.

Module actions (identifier-safe names):

```
{type:'place_fleet', ships:[{id:'carrier', row:0, col:0, orientation:'horizontal'}, ...]}
{type:'fire', row:3, col:5}
{type:'fire_salvo', targets:[{row:3,col:5}, ...]}
{type:'sonar', row:4, col:4}
{type:'lock_shots', round:2, targets:[{row:3,col:5}]}
```

All module actions use the existing wire envelope, for example:

```json
{"protocolVersion":3,"type":"game.action","matchId":"<match-uuid>","commandId":"<unique-command-id>","expectedRevision":7,"action":{"type":"fire","row":3,"col":5}}
```

The angle-bracket values above are explanatory placeholders, not valid literal wire identifiers. Actor identity is intentionally absent and comes from authenticated match membership. Match lifecycle retains its separate existing `match.lifecycle` discriminator.

Initial implementation accepts only `place_fleet` and `fire`. Explicit strict allowed-field/type/phase validation precedes applying rules. Compact placements avoid the generic 256-value parser ceiling; measure maximal legal command through the real parser. Never increase generic limits to accommodate unnecessarily expanded cell arrays.

`availableActions` returns bounded **shape hints and legal targeting masks**, not a list of all possible fleet arrangements or target combinations. Example hint `{type:'fire', targetable:[0,1,...]}` contains only untried public cells. Own readiness, legal UI state and phase are authoritative. `place_fleet` hint advertises legal inventory/orientation, not opponent placement. Events are projected just like snapshots.

New UI files under `mobile/src/games/battleship/`: `Screen.tsx`, `BattleshipBoard.tsx`, `FleetSetup.tsx`, `BattleshipMatchView.tsx`, `BattleshipHelp.tsx`, `PreviewBattleship.tsx`, `session.ts`, and focused tests. Optional `engine.ts` is a thin compatibility re-export only, not a duplicate implementation. New `mobile/src/multiplayer/RemoteBattleshipMatch.tsx` supplies projected state and submit callbacks to shared Battleship presentation. Add `server/test/battleship.integration.test.ts`, `server/test/battleship-client.integration.test.ts`, proposed `qa/battleship-smoke.cjs`, and `docs/battleship.md` in implementation.

Update the existing integration paths in §1, workspace dependencies/lockfile and relevant bundle/test manifests together. New remote renderer receives **projected** types only; local orchestration owns canonical state and passes the same projections into presentation. Do not copy the large Capture renderer or introduce a general registry refactor beyond the necessary metadata/dispatch seams.

## 5. Private information and non-cheating AI

### Projection policy

| Viewer | Allowed | Never sent |
| --- | --- | --- |
| Acting player | Own full fleet and received shots; own outgoing hit/miss/sunk history; own scans and own locked intention; public rules/readiness/result | Opponent unhit ship cells, unsunk ship identity on hits, scans, locked targets, RNG stream |
| Opponent | Their own actor projection; other side's public readiness and resolved shots | Other fleet/scan results/locked coordinates |
| Admitted spectator | Both resolved shot boards and publicly sunk ships, readiness and outcome | Either intact fleet, private scans or unresolved actions |
| Outsider/revoked member | No match state/events/receipts | Any match private data |

Projection must also cover ACK events, duplicate receipts, reconciliation history, available-action hints, error detail, terminal snapshots, viewer rejoin, rematch and debug logs. Canonical SQL state and server operator access remain trusted: hosting on one's device is not protection from a malicious administrator. App viewers are not operators. Offline pass-and-play offers visual privacy, not secrecy from someone inspecting that same device's storage.

A sunk-ship reveal is public only once all its cells were already legitimately hit. No fleet-dependent legal hint, per-ship hit ID, serialized occupancy cache, random seed or debug serializer may bypass this rule. Setup events carry `actor ready` publicly and no placement payload. For simultaneous first locks, project only lock readiness, never coordinates or hit/miss before resolution. Test recognizable secret sentinel cells in all payloads.

### AI policy boundary

The server hook currently receives canonical state; its adapter must immediately construct a sanitized `BattleshipPolicyView` and call a policy whose type and module cannot access full state. Input contains own fleet, public prior hits/misses/sunk inventory, own authorized scan observations and current legal actions. Independent policy randomness is not the live game RNG or opponent placement seed.

Five proposed levels: (1) uniform legal untried targeting; (2) hunt plus adjacent hit pursuit; (3) orientation-aware hit clusters and parity generalized to remaining lengths; (4) bounded legal-placement likelihood heatmap using observed constraints; (5) bounded fleet sampling and information-aware tie breaks. Because touching is legal, ambiguous neighboring hit clusters must not be treated as one guaranteed ship. Do not fake “Expert” with omniscience. Placement uses bounded randomized backtracking with deterministic fallback, not unbounded rejection sampling; disclose that this need not be uniform over all valid fleets.

Each level must produce a valid action within candidate/node/time budgets, preserve a legal fallback, avoid duplicate targets, and run sliced/off-UI-thread where necessary. Salvo selects a jointly valid distinct batch; Sonar policies weigh information against lost damage; simultaneous policies cannot condition on the enemy's locked action. Test identical policy-view + identical policy RNG yields identical action after changing hidden enemy fleet/seed/lock/scan data. Measure paired mirrored-start tournaments before claiming strength ordering or balance. Offline restored AI is held until explicit Resume; invalidate generations on pause/new game/unmount.

**Coordinator multi-actor gap:** setup has two eligible actors. Existing bot selection only considers index 0, so a ready-to-place computer can be hidden behind a human. Proposed narrow generic correction: choose the first eligible computer among active eligible actors for `computerTurn` and advancement; retain one actor's bounded work and stop when that actor ceases eligibility, then recompute. Never reorder eligible actors based on hidden data. Add regression tests for existing games, both seat orders and simultaneous locks. Alternative sequential setup is lower engineering scope but not the proposed simultaneous-private setup; do not silently substitute it.

## 6. Authority, persistence and recovery

Reuse the coordinator acceptance boundary: authenticate membership (never client actor ID), lock session/match consistently with existing room/lifecycle order, look up actor-scoped receipt, compare full relevant payload hash, validate expected revision/phase/action, apply pure module, validate new state, and atomically persist canonical state, outcome, revision, events and receipt. Recheck session validity after lock wait/before commit. Send success only after commit. Same ID/payload returns stored result; changed payload with same ID rejects. Failed COMMIT acknowledgement is uncertain; discard unhealthy connection and retry original command. Transaction rollback tests must include event/receipt insertion failure.

**Concurrent setup/locks:** retain strict match-wide expected revision. Two independent submissions at revision N may race; one accepts, the other gets a definitive conflict receipt. After refresh, if actor is still eligible and draft is still legal, present retry (or a single explicitly implemented bounded re-submit) with **new** command ID/revision. An uncertain request must first retry the **old** ID/payload unchanged; never rewrite expected revision under the old ID. This avoids claiming the generic protocol supports independent per-actor revisions. Locked round commands also include the round to prevent a delayed target from entering the next round.

Canonical fleets reside only in server DB or the offline saved match. New game should require **no schema migration**: generic versioned JSON already supports it. Both PostgreSQL and SQLite must validate the same state. If command journal recovery or new queries require changes, update the SQLite exact SQL catalogue; do not assume PostgreSQL additions automatically work on Android. Do not edit historical migrations.

Offline `battleship` session version 1 stores canonical state, seat kinds/AI levels, current local viewer/handoff and held-computer state, plus private local setup draft if not yet committed. Checkpoint draft changes and accepted moves immediately. Validate independent ownership and corruption/future versions; preserve other games and unknown sessions. Reveal lock always returns on cold load, background or device handoff. LAN mode never writes its projection into the offline session slot.

### Pending actions and reconnect contract

- Existing client handles in-process pending maps, receipt replay, pause and navigation ownership. Keep one pending intention per match, one delivery owner, stable command ID/payload/revision on uncertain retries. Snapshot arrival alone never proves acceptance of a particular command.
- Disable conflicting interactions until matching receipt and a sufficiently new snapshot are known. Never regress a newer displayed snapshot when an older ACK-related fetch arrives. Reconcile periodically even on a healthy socket; handle incomplete event windows by replacing authoritative projection rather than inferring missing shots.
- Capture immutable server/trust/player/match/connection generation and navigation epoch before every async operation; after every await reject stale owners before mutation or credential use. Leaving a screen is not leaving a room or resigning. Reopening restores pending command; changing game/server must not deliver it elsewhere.
- **Actual gap:** current pending maps are not durable across app process death and `connect` clears them. For complete “retry the exact intention after force-close” support, add a small injected `PendingCommandStore` to the shared client (proposed `packages/multiplayer-client/src/pendingStore.ts`) and native adapter (proposed `mobile/src/multiplayer/pendingStore.ts`). Write bounded versioned entry **before** send; retain until receipt + projection reconciliation, then delete. Key by verified server identity/trust, player, match and command; verify stored envelope on load. Store no credentials. Placement/locked-shot bodies are private: use secure app-private protection, never ordinary shared game preferences or diagnostic logs. SecureStore size limits must be measured with maximum fleet command; fail safely and offer actionable retry if durability cannot be established, rather than sending without the promised guarantee. Browser preview may use memory-only with explicitly limited cold-reload guarantees, or a separately reviewed private journal design.
- Journal startup must authenticate the same identity before replay, restore uncertain state and reconcile by original ID. Never auto-replay from a different account or new server pin. A rejected stale command is resolved, not endlessly retried. Cleanup failure must not cause duplicate new intentions. Test kill boundaries before/after journal write, after commit/before ACK and after receipt/before journal deletion.
- If durable journal is deferred to reduce first-release scope, label **process-death pending-command certainty unsupported**, reload authoritative state without automatically repeating an unknown intention, and block claiming this acceptance gate. Recommend including the native journal in the release scope.

## 7. Variants: concrete proposed rules, compatibility and balance questions

These are curated rules, not assertions about official variants. Each uses the same placement/privacy/receipt machinery and versioned settings.

| Preset | Proposed rule | Complexity / bot impact | Open balance questions |
| --- | --- | --- | --- |
| Classic | 10×10, 5/4/3/3/2, alternating single shot | Baseline; all AI levels | Measure first-player win rate, match length and placement distribution |
| Quick Fleet | **7×7**, 4/3/2 (three ships, 9 cells), alternating single shot | Low incremental scope; parameterized board/fleet/labels and AI | 7×7 vs 8×8 and 4/3/2 vs 3/3/2 remain tunable **before** release; proposed locked initial values are 7×7 and 4/3/2; verify duration and small-screen usefulness |
| Salvo | Classic fleet; at turn start budget = own unsunk ships. Select that many distinct untried cells, capped by remaining untried cells; confirm once; resolve all together with no intermediate feedback; then opponent turn | Medium; batch UI/validation/events; AI ranks a batch, not feedback-adaptive sequential shots | Snowball from early sinks, game length and whether later handicap needed. No extra shots and no carrying unused budget |
| Sonar | Classic single-shot turns; **2 charges/player/match**. Scan replaces the **whole turn's shot**. Center must be interior (rows/cols 1–8 on 10×10) so area is always full 3×3; private result counts **all occupied enemy ship cells**, including already hit/sunk cells, from 0–9. Ships never move, so repeated same center rejected without cost; different overlapping scans allowed. No cells marked hit and no exact ship identity revealed | Medium/high; private observations, scan UI and information-aware AI; count constraints constrain posterior fleet sampling | 1/2/3 charges; whether counting all vs only unhit cells is more intuitive; scan strength early vs late. Initial proposal deliberately counts all, so observations remain stable |
| Simultaneous locked shots | Classic board/fleet; each surviving player privately locks **one** untried target per round. No editing after lock. When both locked, resolve both against pre-round fleets atomically, then assess outcome. Both destroyed ⇒ **draw**; one destroyed ⇒ other wins; otherwise next round. No shot result before both locks; no timer/automatic timeout shot | High; multiple actors, secret locks, round resolution, reconnect, lifecycle and bot scheduling. Bots use pre-resolution information only | Removes sequential first-turn advantage by design, **not proof of overall balance**. Study ties, stalling, information effects, host trust and placement fairness |

**Simultaneous edge policy:** no submit cancellation; no reveal on disconnect. Explicit resignation immediately ends the game without resolving/revealing remaining private locks. A mutually accepted draw also clears pending locks without reveal. Draw/rematch offers are lifecycle events, not gameplay locks. No rematch during an ongoing round. Both first and second lock submissions increment revision; resolution events share the second accepted command's revision with distinct ordinals. Round outcome must never be checked after only one shot.

**Combination compatibility (future only):**

- Quick Fleet + Salvo is technically compatible: budgets 3→2→1; likely stronger snowball on smaller board. Separate preset ID/rules tests and balance data required.
- Quick Fleet + Sonar is technically compatible: full 3×3 center rows/cols 1–5 on 7×7, likely too informative with two charges; start with **one charge only in a future named combo**, not silently inherited default.
- Quick Fleet + simultaneous is mechanically compatible with one shot/round; measure draw/length effects.
- Salvo + simultaneous is mechanically compatible **if** budget freezes at round start, both complete batches are locked, all resolve against pre-round state and mutual destruction draws. High complexity and strong snowball: defer.
- Sonar + Salvo: **unsupported initially**. “Replace one shot” versus “replace whole turn” is unresolved; proposed future whole-turn replacement is simplest and differs from spending a single salvo slot. Reject the combination rather than guessing.
- Sonar + simultaneous: **unsupported initially**. Future choice could lock either a scan or a shot, resolve scans privately only after both locks, and reveal only generic submitted status. Mixed-action information timing needs a dedicated spec and AI policy; no implicit implementation.
- Three-way combinations are unsupported until each pair and full combination have named, tested rules. Server normalization rejects unsupported settings; client hides unavailable presets based on capabilities. Save exact preset/version rather than mutable feature toggles.

**Recommended release order:** Classic → Quick Fleet → Salvo → separately evaluated Sonar and simultaneous. If Jon chooses all variants at once, retain separate milestones/capability flags and expand effort/testing; do not represent combinations as free.

## 8. Phone UX, accessibility and game lifecycle

Use existing intent-first **Play locally / Host a game / Join a game** flow. Opening choices creates no server, room or new save. Local setup draft survives Back; explicit New match confirmation replaces only Battleship. Host/join delegates to current LocalNetworkScreen, QR approval, saved-server and room flows; room setup shows preset and lobby shows seats/readiness. Starting Android hosting is not joining as player or creating a room.

Board is the primary surface, safe-area measured. Portrait phones display one full-width board at a time: **Targets** and **My fleet** tabs; firing is possible only on Targets, with distinct read-only own board. Tablet/landscape may show both only when measured dimensions remain usable. Do not put the whole gameplay page in a ScrollView. Short panels/dialog bodies may scroll at large text sizes; confirmation buttons remain reachable. Keep settings/help in a menu, not repeated technical copy over the board.

A 10-column board on a 360dp phone cannot truthfully provide 48dp independent cells at fit scale. Therefore implement precise **tap-to-select then Confirm shot**, selected coordinate readout, plus accessible row/column picker or zoomed targeting mode with ≥48dp choices. Main buttons and setup controls remain ≥48dp. Do not use overlapping enlarged hit regions that make adjacent cells ambiguous. Test edge cells, letter/number headers, scale transforms, native root coordinates and orientation changes. Ship setup must work by tap/rotate without dragging; drag may be optional later.

Differentiate unknown/water/hit/sunk/selected through shapes/patterns/text, not color alone. Semantic label example “E7, unknown, selected”; own fleet labels include authorized ship details only. Screen-reader order must not expose hidden boards under a cover or offscreen tab. Keyboard/D-pad navigation and explicit Confirm, accessible orientation controls, visible focus, reduced-motion/reduced-feedback support. Announce one meaningful action result at a time, not 100 cell updates. Never announce opponent private setup or scan aloud on a shared-device handoff.

Pass-and-play uses an opaque privacy curtain before each next player's setup/turn; remove private content from render/accessibility tree, not merely dim it. Explicit “Pass to Player 2” then **Reveal**. Cover on AppState background, blur, reopening and cold restore; Back cannot dismiss mandatory privacy reveal. Clear prior selections, scan overlays, drafts and announcements on viewer/match changes. Setup rotates the device only through explicit UI, not automatic view of the other fleet.

Lifecycle uses coordinator resign/draw/rematch routes; no parallel Battleship lifecycle protocol. Require both human consents for draw/rematch per existing rules; respect current computer-participant constraints and show unavailable reasons. Test module resignation during setup, combat and lock phase. Natural win clears stale offers. Fresh rematch creates new match/room link exactly once, new setup/placements and new randomness, never copies previous fleet. Preserve effective preset; explicitly selected seat swap follows existing consent. Public draw support does not imply the AI can accept draw offers.

Disconnect/back/close pauses UI only. No implicit resignation, room departure, host stop or timeout. Explicit leave applies existing membership/host transfer rules; spectators can leave without resigning. A hosting Android player's app/service interruption must not give other clients false victory. Restoring any match resets transient selection/dialogs while retaining durable intent and private readiness.

## 9. Verification plan and security gates

### Focused automated coverage

1. **Engine/property tests:** every fleet bound, overlap, touching allowance, two length-3 identities, malformed/extra fields, floats/NaN/out-of-range/oversized arrays; random placement termination and valid inventories; no mutation; no repeat shot; hit passes turn; sinking and victory; both first seats; setup cannot shoot/reposition; roundtrip saves and impossible-state rejections. Replay random legal games to completion with bounded shot count.
2. **Projection/AI:** every viewer and event/ACK/receipt path; no fleet/scan/lock sentinel leaks; no secret-dependent hints; per-level hidden-information invariance and legal fallback; human-first and bot-first setup; worst-case AI budgets; local cancellation/held resume. Verify sampler constraints when ships touch.
3. **Protocol:** maximal legal setup/salvo through raw parser, actual HTTP/WSS actions and response validators; unknown action/fields/version, too-large/deep JSON and polluted keys. Include one accepted action, not only rejection tests.
4. **PostgreSQL:** use existing isolated private Unix-socket cluster, no ambient production URL; two actor setup race, duplicate ID, cross-actor ID reuse, changed payload, competing revisions, revocation/session expiry during lock wait, rollback injection, uncertain commit, service reconstruction and event-window overflow. Both app clients traverse real loopback TLS. Test room/start/leave/rematch lock ordering and unique fresh rematches.
5. **SQLite/Android host:** same legal game and authority/privacy/receipt cases against real adapter, exact catalogue coverage, queue ownership, bot advancement and committed state recovery. Add Battleship to existing host test journey and compiled embedded bundle manifest. Process-kill/WAL test establishes store recovery, not device power-cut proof.
6. **Client/journal:** lost ACK after actual commit, poll before ACK, newer snapshot before old ACK fetch, repeated retry taps, pause/resume, switch server/game/match during every awaited stage, stale 401, leave/reopen, restored journal and storage failures. No wrong identity delivery and no permanent stopped polling.
7. **Local UI/save:** setup by touch, rotate, invalid placement feedback, randomize, handoff, human/computer legal game, finish/rematch, write failure, background, cold hydration, explicit AI Resume and independent games' saves. LAN navigation/reload never overwrites offline state. Existing library resume badge uses new codec.
8. **Rendered journeys:** two actual app clients on loopback TLS/disposable DB; setup, shot, hit, sink, win, spectator, reconnect, resign and rematch. Deterministic fixtures may speed rare positions but must remain test-only and labeled in evidence, not product text.
9. **Variants when enabled:** full salvo budget/cap/duplicates and no intermediate feedback; scan count edges/charges/private history/repeat centers; simultaneous lost-first-lock ACK, hidden lock, both-lock race, draw and resign while waiting; combinations rejected until supported.

### Required project commands during implementation (not run in this planning task)

From clean matching source: `npm ci`, `npm run build --workspaces --if-present`, `npm run typecheck`, `npm test`, `npm run check:expo`, `npm run export:android`, `npm run export:web`, `npm run test:tablet`. Run focused Jest paths via `npm test --workspace mobile -- --runTestsByPath ...` and `npm test --workspace server` on suitable isolated executor. Ensure new package tests really appear in Jest selection; update standalone server harness build list. Add the proposed Battleship browser runner to CI/root scripts deliberately rather than inventing an existing command.

Run `npm run test:android-host` under the documented Node SQLite-capable runtime (host compiler targets Node24), not assuming the CI Node22.22 environment suffices; verify actual SQLite support. Retain normal Node22 server/Ubuntu proof. Run Ubuntu installer test suite and appropriate privileged fake-host checks only in the established disposable harness; do not run an install on this workstation. Native JUnit/lint/assembly, signed APK and real device tests are separate release gates. Use current repository-specific checks; this checkout has no generic `scripts/dev-gate`, `install-hooks`, `check-skills` or `check-owasp` commands, so do not fabricate them. Record OWASP review explicitly.

Capture before/after full-page and focused-board screenshots at 320/360/390/430dp portrait, phone landscape and ≥600dp tablet, with large fonts and reduced motion; inspect target selection, covers, button/title overlap, safe areas and all edge cells, not just horizontal overflow. Use loopback-only preview and verify actual listener address. Screenshots prove layout, not live LAN or hidden-information security.

### OWASP Top 10 release checklist

| Category | Battleship-specific review + executable negative evidence |
| --- | --- |
| A01 Access control | Outsider/spectator/revoked actor cannot place/fire/advance bot or read fleets/scans; swapped match/room IDs and historical receipt reads denied. |
| A02 Crypto | Existing TLS pin/trust/secure credentials retained; private native journal/host files protected; inspect redacted logs and test changed pin rejection. |
| A03 Injection | Strict exact-key bounded JSON, parameterized SQL, no shell use for gameplay; fuzz IDs/coordinates/prototype keys. |
| A04 Insecure design | Non-cheating AI, private projections, lock secrecy and bounded brute-force/setup/scan attempts; reject unauthorized seeds and state replacement. |
| A05 Misconfiguration | Existing private LAN bind/firewall/origin policies, no debug canonical state endpoint; inspect assembled bundle and exposure. |
| A06 Components | Fresh audit at implementation/release; compare dependency baseline and real runtime reachability. Historical advisory text is not current status; no unreviewed waiver. Prefer no new runtime library. |
| A07 Authentication | Expired/revoked session, pairing approvals and retry ownership under identity change; no tokens in URLs/logs or game saves. |
| A08 Integrity | Versioned state/projection validation, deterministic bundle inputs, lockfile and provenance/signing review; tamper and incompatible-version rejection. |
| A09 Logging | Audit authorization failures/command ID/revision/outcome without fleet coordinates, scan/lock bodies or credentials; test redaction on rejected payloads too. |
| A10 SSRF | No new URL fetching; existing manual/QR server input stays constrained by current LAN/trust policy; reject malicious/non-LAN endpoint forms where existing policy requires. |

## 10. Phases, acceptance criteria and effort bands

Indicative **engineering effort**, not elapsed-time commitments. Assume one engineer familiar with this code plus independent review, functional toolchain and available test hardware. Bands include implementation and focused tests; they are uncertain because main drift, native packaging, SQLite parity and command journaling can dominate. Do not add overlapping bands as a promised deadline.

| Phase | Deliverable and acceptance gate | Rough effort |
| --- | --- | --- |
| 0 — baseline/spec | Fresh current-main inspection; preserve `.hermes`; establish actual gates; lock Classic rules/privacy and scope; confirm host/package manifests and existing test selection. | 0.5–1.5 engineer-days |
| 1 — pure rules/projections | Package + manifest, strict setup/action/state validators, private views, engine/serialization/property tests; no production registration yet. | 2–4 days |
| 2 — local play/AI | Native setup/boards/handoff, five bounded policies, save/restore and library entry; playable complete Classic game without network; phone/accessibility proof. | 3–6 days |
| 3 — hosted authority | Registry/client manifest/renderer, lobby settings and computer controls, eligible-bot scheduling, PostgreSQL + SQLite tests; real two-client setup→win. | 3–6 days |
| 4 — interruption/lifecycle | Durable native pending journal, identity/revision handling, cold kill/lost ACK, resignation/draw/rematch/privacy regressions. | 2–5 days |
| 5 — release qualification | Full regressions, OWASP, packaging on both hosts, exports/native builds, screenshots and physical two-device/LAN acceptance, operator-reviewed rollout. | 2–5 days plus external device/signing/host wait |

Classic end-to-end is plausibly **about 12–28 engineer-days**, not a delivery promise. If reusable journal or scheduling work grows, re-estimate after phase 0/3. A local-only prototype is smaller but does not satisfy the recommended complete integration scope. Additional incremental bands after stable baseline: Quick Fleet **0.5–2 days**, Salvo **2–4 days**, Sonar **3–6 days**, simultaneous **4–8 days**; combined modes/balance study and physical qualification add further work. Confidence is medium for pure rules, lower for native journal/hosting/lifecycle interactions. Record measured scope after each phase.

## 11. Rollout and rollback

1. Implementation branch and review are future authorized work, not created now. Baseline all unrelated games and save fixtures before editing. Keep changes additive, no broad shell/navigation rewrite.
2. Land rules/tests, then local/private UI, then hosted compatibility. Avoid advertising a capability before its full renderer/validator/host bundle exists. An old server must return clear unsupported-game guidance; an old client cannot join a new game it does not understand. Existing games remain usable where protocol/version compatibility permits.
3. Produce matched app, Ubuntu server and embedded Android-host artifacts from reviewed SHA. Verify new registry entry, compiled package presence and source/hash manifests in each. APKs require existing authorized signing identities; no new key or credential changes. Test installer update/backup/restore on isolated host. Do not call a JS export a signed APK.
4. Test Classic first with household fixtures, then an opt-in developer candidate on actual Android clients and intended private LAN. Android host: UI/process death, explicit stop, screen-off, Wi-Fi change, notification and power management. Ubuntu host: unchanged identity and data across update/restart. Record approvals and residual release holds honestly.
5. Initial runtime rollback should **disable creation/discovery of new Battleship rooms while keeping its module available to load existing matches**. Proposed creation capability/feature gate must be implemented and tested, not assumed present. Do not remove a registered module while persisted matches still need it. Preserve offline session envelopes on app downgrade; older apps may leave unknown saves inaccessible but intact.
6. Full binary rollback to a build without Battleship is not transparent: it cannot open new Battleship matches. Prefer forward fix or a compatibility build retaining deserialization. If database restoration is unavoidable, use coordinated maintenance and matched identity/data backups, clearly account for post-backup progress loss, and never auto-restore a stale whole database solely to remove one game. SQLite uses its documented consistent backup/recovery path, not copying a live DB while ignoring WAL.
7. No SQL migration is planned. Any later migration requires explicit forward/backward compatibility analysis on PostgreSQL and SQLite; never erase fleets/receipts to make rollback “work”. Variant feature gating leaves saved rules semantics stable; do not reinterpret an existing `naval-1` game after a balance change.

## 12. Risks, open decisions and completion definition

**Key risks:** stale local checkout (confirmed); generic bot scheduler only inspecting first eligible actor (confirmed); client projection/renderer fallthrough and Capture-only lobby controls (confirmed); in-memory-only pending actions (confirmed); hidden data in snapshots/events/receipts/logs; 10×10 touch precision; native host bundler allowlists; dual database semantics; unmeasured AI strength and variant balance; physical host/phone availability and current dependency-release status.

**Defaulted product decisions to review, not blockers to preparing implementation:** touching allowed; sink identity revealed only on sink; no postgame automatic reveal; random initial Classic starter; Classic+Quick first rather than all combinations; Quick 7×7 with 4/3/2; Sonar 2 full-turn scans counting all occupied cells; no timers; safe public spectators; native durable command journal included. Rules/branding can be changed before versioned release; do not pretend these are previously approved preferences.

**Implementation prerequisites:** then-current checkout and green baseline; supported PostgreSQL and Node SQLite-capable test executors; release target/signing/device availability when reaching release qualification. There is no blocker to this plan artifact. No current production version, running household deployment, signing permission or hardware test result was inferred from old documentation.

**Done means:** Battleship appears in the real library; local/computer/pass-and-play retain private saves; both host types run the same authoritative rules; actor and spectator projections leak no fleets; replay/reconnect/lifecycle tests pass; actual phone controls are usable; package manifests contain the new game; full current regressions/OWASP are reviewed; signed/device/deployment gates are separately recorded. Merely adding a screen or passing engine tests is not completion.

### Planning closeout

Only this standalone plan and the documented generic task-tracking state were written. No source changes, migrations, branch changes, commits, builds, test execution, host operations or deployments were made. Current-main drift was inspected through pinned remote reads; implementation must revalidate that baseline before starting.


## 13. Capture UI lesson cross-check — mandatory implementation acceptance addendum

**Added 2026-11-07, planning only.** Read the standalone [Capture UI cross-check](battleship-capture-ui-crosscheck.md) before implementation. It maps **34 applicable lessons (CUI-01–34)** and four nonapplicable Capture-specific transfers to pinned sources, prior coverage, explicit requirements and concrete tests. All acceptance results remain **not run**. Main was rechecked as `bb7f437f921137bae51f122ee5853162efb706e2`; no checkout/source changes were made. Historical recall/search is partial and truncated, so this is the evidenced set recovered, not a claim that every historical lesson is known. The earlier planning closeout describes the original pass; this follow-up additionally writes the companion checklist and documented tracking state.

### Requirements added or sharpened by the cross-check

- **Measured layout (CUI-01–04/30):** one shared local/LAN/shell geometry contract; record actual board/cell/control/safe-area bounds. Landscape or ≥600dp alone cannot justify two boards. Add 640×272 and 640×320 short-landscape cases and 200% text. Keep dialog confirmation reachable, separate from scrolling body; safe areas and keyboard must not hide it. Accessible ≥48dp row/column picker is the recommended precision fallback; a fit-scale 10×10 grid is not claimed to have 48dp cells.
- **Actual native input (CUI-03–06):** test all 100 cells, headers/outside, boundaries and corners with different nonzero React-root and window origins. Root-relative pageX/pageY must not be mixed with measureInWindow. Add fractional transforms, child/background target parity, rotation, pointer cancellation/contact replacement/outside release; gestures never submit shots. Separate own-board inspection from target selection; re-tap deselects, invalid targets explain why, stale targets clear on ownership changes.
- **Shared primitives with explicit adaptation (CUI-12/14):** current BoardGameLayout requires Flip and caps status at 1.2×; do not inherit meaningless controls or treat a cap as large-type support. BoardGameDialog's own footer does not guarantee an arbitrary child confirmation is reachable. Reuse chooser/dialog/buttons and generalize only the necessary layout/focus contracts; do not import Capture-specific rules, 48dp overlapping territory hit arbitration or territory rendering. Give the topmost panel Back/Escape ownership, use platform-correct native/DOM focus, clean up handlers, restore focus without stealing inspection. Privacy cover remains nondismissible.
- **Drafts and hydration (CUI-08–11):** preserve local/network drafts across Back/panel switches; Cancel discards only the uncommitted draft. Dependent creation controls wait for hydration. Failed/synchronously throwing reads must not write defaults; retry must not overwrite edits. Keep raw Android room-code composition until submit, preserve drafts across tabs, validate paste and latest edit/keyboard-submit ordering through the existing entry component. Server pairing approval comparison remains exact. Real IME validation is a device gate.
- **Truthful copy, recovery and next action (CUI-07/19/34):** concise labels without diagnostics or fixture banners; keep current actor, readiness, next legal action and short first-turn help in both local and LAN. Reuse bounded notice history/coalescing; transient five-second errors must leave persistent pending/reconnect recovery. Quiet only already-reconciled computer revision races, never rejected player moves. Test expiry, repeat errors, scope changes and no private payload/credential logging.
- **Privacy, state and accessibility (CUI-13/15–21/27):** add secret-dependent prompt/control noninterference tests; background while private dialog is open; stale callback under cover; explicit Ready/Confirm versus Back/Okay semantics. Check contrast, shape/text redundancy and 200% type, TalkBack/D-pad and one meaningful result announcement. Replayed ACK/snapshot must not repeat alerts. Scope and cancel queued private announcements. OS app-switcher screenshots require installed-device inspection; JS cover alone is not that proof.
- **Personal view and confirmed history (CUI-22/25/26):** local tabs/theme/zoom/help/history never control another device or change match rules. Remote moves must not steal deliberate inspection/focus. Deduplicate confirmed sanitized shot history; disclose incomplete history; local clear is not host deletion. Keep versioned preset semantics independent of saved defaults.
- **Conditional rendering/performance (CUI-23/24):** if zoomed targeting is chosen, keep viewport-sized root and appropriate inner transform, sharp screen-sized labels/strokes and aligned targets; no zoom-squared canvas. Bound decorative effects and geometry work. Record representative-device performance budgets and measurements before claims; the accessible picker does not require importing Capture's globe renderer.
- **Discovery and delivery (CUI-31/32):** prove older active match and unfinished lobby remain resumable amid >100 historical records. HTTP actions must update socket viewers with the same private projection contract as polling/receipts. Exercise observer revocation and both database adapters.

### Acceptance and phase integration

The checklist's **Matrix M** extends §9: portrait 320×640/360×800/390×844/430×932, landscape 640×272/640×320/844×390, tablets 600×960/1024×768; record logical native units separately from browser CSS pixels. Cover safe-area offsets, 1×/2× font, reduced motion, relevant keyboard states and every setup/privacy/pending/error/completion surface. Keep fixed viewport/zoom full-page plus focused-board before/after pairs, exact SHA and fixture provenance; inspect images. Do not invent a before screenshot for Battleship before it exists: use existing shared surfaces and then the first game baseline.

Add **CUI-29** to browser runner design: responsive/AI journeys use real timers in an isolated context, not the frozen arcade clock; await measured layout and preserve failing screenshots/console diagnostics before teardown. Maintain a per-ID evidence ledger with command, SHA, environment/device, artifact and passed/failed/blocked/not-run status. Named existing Capture tests are references, not evidence of Battleship passing.

- **Phase 0:** decide precision picker versus optional zoom, layout measurements/split threshold and representative devices; review shared primitive adaptations and conditional gates.
- **Phase 2:** close local CUI-01–17, 20–27, 30 and 34 as applicable, with real layout evidence and independent-save regressions. Check stale intent callbacks as well as ordinary Start/Cancel.
- **Phases 3–4:** close network portions CUI-08–11, 17–22, 25, 31–32 using two independent actual app clients and PostgreSQL/SQLite; preserve privacy/pending authority and live polling after failed resume.
- **Phase 5:** close CUI-28–30 and 33; record exact native binary/device/TalkBack/IME/app-switcher, physical LAN and performance limits separately. No browser screenshot or mock-native event test replaces installed Android touch proof.

P0 requirements block release for privacy/data/authority failures; P1 requirements block baseline usability qualification; P2 gates become required when their optional zoom/decorative behavior is enabled. Four explicitly nonapplicable items (CUI-N01–N04) explain why geographic fidelity/regions, army badges, tactical-defense/occupation and 2–8-seat details are not copied. Existing sections remain in force; this addendum supplies missing concrete requirements rather than claiming implemented coverage.
