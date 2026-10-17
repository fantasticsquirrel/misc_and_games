# Capture the Globe QA status

This is the concise QA record for [Capture the Globe in the README](../README.md#play) and the detailed [implementation plan](plans/capture-the-globe.md). The implementation is complete, but this is **not production-release approval**: installed-device, physical-network, dependency-advisory, signing, distribution, and deployment gates remain open. The broad matrix below predates the final card-art runtime change; current-source focused validation is recorded separately and is not mislabeled as a repeat of that matrix.

The TAP payload in `/tmp/capture-globe-final-host-lifecycle-11.log` reports 1/1 passed in 90.7 test seconds. It covered the complete offline lifecycle, restored-computer pause/resume behavior, the authoritative LAN lifecycle including across-turn reopen, and mixed offline/LAN setup for every 2–8-seat count over an actual disposable PostgreSQL database and loopback TLS. The invoking command was separately reported with exit status 2, and the saved log has no shell-status footer that can disprove that report. Consequently this is retained as successful test-process evidence, **not** claimed as a clean command gate. Its checked-in copy is the [sanitized lifecycle log](../evidence/capture-globe/final/lifecycle.log).

## Final automated matrix

| Gate | Actual result | Evidence |
| --- | --- | --- |
| Mobile | 72 suites / 1,246 tests passed | `/tmp/capture-globe-final-mobile-2.log` |
| Server | 62/62 passed with disposable PostgreSQL and exact-loopback TLS | `/tmp/capture-globe-final-server-2.log` |
| Root | 21/21 passed | `/tmp/capture-globe-final-root.log` |
| Native LAN spike | 18/18 passed | `/tmp/capture-globe-final-spike.log` |
| All-workspace typecheck | Passed | `/tmp/capture-globe-final-typecheck-final.log` |
| Expo dependency alignment | Passed; dependencies reported up to date | `/tmp/capture-globe-final-expo.log` |
| Rendered host lifecycle | TAP payload 1/1 passed in 90.7 seconds; invoking command separately reported exit 2, so command gate remains unresolved | `/tmp/capture-globe-final-host-lifecycle-11.log` and the [sanitized copy](../evidence/capture-globe/final/lifecycle.log) |

The final worktree includes production runtime changes: private same-device handoff, LAN rematch/open recovery, stricter match-query/CORS handling, and shared illustrated card controls. It also removes the production screenshot-fixture hook and moves lifecycle data to a test-only fixture. Failure diagnostics outside the selected evidence remain temporary `/tmp` artifacts and must not contain credentials, pairing codes, tokens, or other secrets.

## Current-source focused validation

The final card controls use original code-native geometric artwork: paired field chevrons, an armored diamond, a signal/battery reticle, and a multi-axis wild-command mark. Offline and LAN dialogs share the same component while retaining exact accessible names and radio selection state. Mobile typecheck and focused component/offline/LAN UI tests pass. Web export also passes. The targeted phone/tablet browser capture is authored to require all four art marks, but Chromium cannot start in the managed finalization sandbox (`sandbox_host_linux.cc: Operation not permitted`); therefore no stale pre-art card screenshot is presented as current-art proof.

The later geography increment was run in an explicitly unrestricted sandbox
where a real loopback listener and Chromium both work. The dedicated runner no
longer intercepts `capture.local`; it serves the exported app on exact
`http://127.0.0.1:8127`. Phone and tablet runs pass selection, pinch, pan,
wheel, fit/reset, target-size, setup, card-art, and browser-error assertions,
and capture all three maps. Atlas is generated from checked-in Natural Earth
1:50m v5.1.2 land with zero authoring-audit overlap/gap/excess and the original
48-node/91-edge/10-route graph fingerprint. Evidence and honest limits are in
[the geography record](capture-globe-geography.md).

The later continental increment adds a fourth runtime ID while exposing three
new-match choices. `ringlands-v2` is Ringlands Continents; legacy `ringlands`
remains valid for old saves and active canonical states. Its dedicated original
baseline and after evidence passes at 320×640 and 1024×768 over real loopback,
including 48dp controls and continental touch selection/pinch/pan/fit. The
offline generator reports six continuous continents, 48 territories, two
holes, 84 derived land borders, seven audited sea routes, a connected 91-edge
graph, and zero overlap/gap/excess. This remains software-rendered evidence,
not installed-device or physical-network validation.

The new four-map full paired tournament ran 860 games at a declared
1,000-action cap. It completed 339 and retained 521 as censored; every censored
game was still changing ownership, none stopped because a policy returned no
action, and all AI turns stayed inside declared budgets. Ringlands Continents
completed 45/175 mixed-seat runs, compared with Atlas 40/175, Archipelago
32/175 and legacy Ringlands 84/175. Only one setup seed was selected per
map/case; opener and level repetitions are correlated. These results are
bounded comparative pacing coverage, not fairness, Elo, human-play or
monotonic-strength proof.

Current continental-source verification passed: four Python generator tests;
73 mobile suites / 1,258 tests; 21 root tests; 62 server tests over disposable
PostgreSQL and exact-loopback TLS; all-workspace typecheck; Expo dependency
alignment; Android and web exports; and the final two-viewport Chromium runner.
The focused post-hardening Capture rerun passed 43 tests plus 11 root/browser
contract tests. A fresh npm audit still reports 47 high affected-package
records and no critical/moderate/low records, so it is recorded as an open
supply-chain gate rather than a passing security check. The incremental
OWASP Top 10:2025 disposition is checked in with the continental evidence.

The asymmetric v3 increment adds a fifth loadable runtime ID while keeping the
same three new-match choices. New Ringlands matches use `ringlands-v3`;
`ringlands` and `ringlands-v2` continue to deserialize and render without
migration. Its pinned Shapely 2.1.2 audit and independent reconstruction report
48 valid territories in unequal 20/9/11/8 regions, 15 land components, one
hole, 15 multipart territories, 74 derived land borders, seven audited sea
routes, connected map/region graphs, strict interior polylabels, and zero
overlap/gap/excess/symmetric difference. The actual exported-app browser pass
completed at 320×640 and 1024×768 with all 48 controls, selection, two-contact
pinch, one-contact pan, wheel, Fit, Reset, and zero captured browser/HTTP
errors. Preserved v2 before views and v3 fitted/full/close-up views are in the
[v3 evidence record](../evidence/capture-globe/ringlands-v3-variety/README.md).
This is software-rendered evidence, not installed-device or physical-network
validation.

The v3-only full pairing profile ran 215 seeded software games at a fixed
1,000-action cap: 175 mixed 2–8-seat opener/level rotations plus 40 two-seat
policy comparisons. It completed 59 and retained 156 as censored; every capped
game was still changing ownership, none stopped because a policy returned no
action, and every run stayed within its declared action/candidate/rollout
budget. Completion fell from 8/10 at two seats to 0/40 at eight seats under
this deliberately short cap. Only one setup seed was selected per seat case,
and opener/level/assignment repetitions share it. The Wilson intervals and
region capture/hold counts are therefore descriptive correlated coverage—not
independent evidence, Elo, human-play balance, bonus validation, or monotonic
policy proof.

Current v3-source gates pass: 10 combined v2/v3 Python authoring tests and both
deterministic `--check` commands; 73 mobile/shared-package suites with 1,260
tests; 62 server tests over disposable PostgreSQL and loopback TLS; 21 root
contract tests; all-workspace typecheck; Android and web exports; and the final
two-viewport exported-app browser run. A fresh dependency audit still reports
47 high affected-package records and 0 critical/moderate/low, so supply-chain
disposition remains open. One server run made concurrently with the long,
CPU-saturating mobile suite hit the pre-existing cross-game stale-operation
timing guard; the isolated complete server rerun passed 62/62 and is the
recorded gate.

## Meridian Reach v1 increment

Meridian Reach adds the sixth loadable runtime map ID and remains a new map
rather than mutating any prior geography. The exact authoring gate passed 9/9
focused tests; the combined v2/v3/Meridian authoring run passed 21 tests and
all deterministic `--check` commands. The current whole-repository run passed
21 root tests, 18 native-LAN spike tests, 63 server tests over disposable
PostgreSQL and exact-loopback TLS/WSS, and 73 mobile/package suites containing
1,274 tests. All-workspace typecheck, Expo dependency alignment, web export,
and Android export pass.

The actual exported-app Meridian browser run passed at 320×640 and 1024×768:
48 controls, real touch selection, distinct-contact pinch, one-contact pan,
wheel, Fit/reset, 2/8-seat setup, card art, all three current new-match maps,
and no captured browser/page/HTTP errors. The user-reviewed accepted tablet
checkpoint replaced the rejected rounded cookie-like masses and rectilinear
waffle grid with unequal continental extents, a major gulf, headlands,
peninsulas, and irregular shared-border subdivisions. Both checkpoints are
preserved in the [design record](capture-globe-meridian-reach.md).

The refreshed actual-host rendered lifecycle passed 1/1 in 690.3 test seconds
using disposable PostgreSQL and exact-loopback TLS. It covered offline and LAN
setup for every 2–8-seat count; trade, deploy, fortify, attack, occupation,
elimination, victory, and rematch; private hands and same-device handoff; two
save reloads; restored-AI pause/resume; cross-turn LAN reopen; and durable
two-client rematch. On this software-rendered host, evidence captures require a
bounded 120-second screenshot allowance. Pairing codes are issued immediately
before each LAN phase so their production expiry is neither weakened nor raced
by the long offline screenshot phase.

The Meridian-only full tournament ran 215 games: 78 completed and 137 remained
censored at the declared 1,000-action cap. All 137 censored games were still
changing ownership, none stopped because a policy returned no action, and all
AI work stayed inside declared budgets. Only one independent setup seed was
used per map/case; opener, level rotation, and seat-assignment repeats sharing
it are paired and correlated. This is descriptive pacing evidence, not a
fairness theorem, Elo estimate, monotonic-strength proof, or human balance
claim.

Fresh dependency audits are not clean: production-only reports 24 high
affected-package records and all dependencies report 47 high records, with no
critical/moderate/low records in either run. No package/lockfile was changed;
the inherited Expo/React Native/Jest/Metro advisory chains remain an open
release gate. The scoped OWASP Top 10:2025 disposition and compact artifacts
are in `evidence/capture-globe/meridian-reach-v1/`. Installed-device, physical
LAN, signing, distribution, and dependency remediation remain unverified.

## Shattered Reaches v1 increment

Shattered Reaches adds the seventh loadable map ID and fourth new-match choice
without changing the six historical map definitions or schema-1 state. The
approved candidate-03 cubic source is hash pinned and adaptively sampled; its
48-territory union has zero overlap/gap/excess/symmetric difference, 82 land
components, 55 holes, 77 positive-boundary land edges, 13 explicit water
routes, seven connected unequal regions, strict interior centers, and no
unreachable fitted phone/tablet controls. Full generation and `--check`
matched byte-for-byte, and the independent authoring suite passed 8/8.

The preserved early exported-app checkpoint passed at 320×640 and 1024×768
with before/after full-page and component captures, all 48 controls, selection,
pinch, pan, wheel, Fit/Reset, 2/8-seat setup, card art, and no captured browser
errors. A supervising host subsequently repeated the post-export run with two
passing journeys under `/tmp/capture-globe-shattered-evidence/final-host/`.
Original-resolution inspection confirms the approved silhouette, lakes, and
island systems remain recognizable at Fit and zoom. The QA source was then
made additive by retaining the same gesture evidence for Meridian as well as
Shattered; that final harness-only edit still needs a host rerun because this
sandbox rejects loopback listeners and Chromium sockets. The command is
`GAME_HUB_EVIDENCE=/tmp/capture-globe-shattered-evidence/final-current node qa/capture-globe-screenshot-runner.cjs`.

The matched full paired profile ran 1,290 games at a 12,000-action cap using
three independently selected seeds per map/case and identical numeric seeds
across Meridian and Shattered. It completed 1,256; 34 remain censored, including
33 still-changing boards and one long no-conquest window. Shattered completed
632/645 versus Meridian 624/645. All AI work stayed inside declared budgets.
Opener/level/assignment repetitions sharing a seed are correlated, so these
are descriptive pacing/coverage results—not universal fairness, Elo,
monotonic-strength, human-play, or bonus-validation evidence.

Current checks pass: 8 focused Shattered authoring tests; 9 research tests and
reproducible graph exports; the seven-map root contract; all-workspace
typecheck; the 73-suite/1,289-test mobile/package matrix followed by the added
focused offline/LAN choice passes; server adapter tests; and web/Android
exports. A supervising-host server run passed 63/64 and independently passed
the Shattered persistence/projection case; it exposed a stale-navigation
failure caused by reusing a fake client in the newly modified client test. The
historical Meridian test is restored and the Shattered room-body assertion is
now an isolated additive test; it typechecks, builds, and passes an isolated
client contract, but the complete current 65-test host matrix must be rerun. This
sandbox cannot start that matrix because its disposable PostgreSQL directory
cannot be `chown`ed (`EINVAL`). A fresh registry advisory request is also
blocked by DNS (`EAI_AGAIN`); no dependency or lockfile changed and prior
inherited advisories remain an open gate. Exact
provenance, graph/raster metrics, simulation results, OWASP Top 10:2025
disposition, artifacts, and supervisor commands are in
[the Shattered evidence record](capture-globe-shattered-reaches.md).

## Rendered proof

The lifecycle harness uses a data-only test fixture with no engine import. It covers offline trade, deploy, attack, occupation, fortify, private same-device handoff, victory, and rematch; a restored held computer turn that remains unchanged until Resume, advances after Resume, and is paused and persisted by All games; mixed offline and LAN setup for 2–8 seats; and the authoritative two-client LAN journey through private hands, an across-turn Leave screen → reopen network → Refresh matches → Open path, victory, and rematch.

Selected success evidence:

- Full layouts: [320 px phone](../evidence/capture-globe/final/rendered-phone320.png) and [1,024 px tablet](../evidence/capture-globe/final/rendered-tablet1024.png).
- Private play: [phone handoff shield](../evidence/capture-globe/final/offline-handoff-phone320.png) and [phone turn handoff](../evidence/capture-globe/final/offline-turn-handoff-phone320.png). The tracked offline/LAN card-dialog captures belong to lifecycle 11 and predate the illustrated card component; they remain privacy/lifecycle evidence only.
- Occupation: [offline dialog](../evidence/capture-globe/final/offline-phone320-occupation-dialog.png), [offline map](../evidence/capture-globe/final/offline-phone320-occupation-map.png), [LAN dialog](../evidence/capture-globe/final/lan-tablet-occupation-dialog.png), and [LAN map](../evidence/capture-globe/final/lan-tablet-occupation-map.png).
- Completion: [offline victory](../evidence/capture-globe/final/offline-victory-phone320.png), [offline rematch](../evidence/capture-globe/final/offline-rematch-phone320.png), [LAN victory](../evidence/capture-globe/final/lan-victory-tablet.png), and [LAN rematch](../evidence/capture-globe/final/lan-rematch-tablet.png).

The LAN reopen proof intentionally stays in the same browser session. Web-preview credentials are memory-only, so a page refresh requires pairing again and is not claimed as network-session resume evidence.

## Visual and empirical evidence limits

The parent personally inspected the original-resolution lifecycle-11 phone/tablet full views plus the pre-art cards and occupation evidence. The Atlas Front map has recognizable original continental silhouettes, geometric territory and troop/owner markers, a khaki/olive/rust treatment, and a tactical grid; controls and text are legible at the captured sizes. The former text-only card gap is now addressed in production source and focused render tests, not waived as optional scope. A new exported-app phone/tablet visual capture remains required on a host that can launch Chromium.

All five AI policies have distinct declared strategies and tested behavior, and each passes the same public-board-plus-acting-hand privacy invariant. The full paired tournament completed 1,890/1,935 games (97.67%) under its fixed seeds, placements, openers, and 12,000-action cap. Forty-five games were censored; 44 were still changing ownership at the cap, one crossed the long-no-conquest threshold, and none stopped because a policy returned no action. Repeated openers and seat assignments share only three seed clusters per map, including two tuning-exposed seeds, so these results are empirical coverage for the sampled profile—not independent proof of universal fairness, region or map balance, or monotonic AI strength.

## Scoped security gate

All OWASP Top 10 (2021) categories were considered for the Capture increment and the inherited LAN path. The dispositions below are scoped evidence, not a blanket security clearance:

| Category | Scoped disposition |
| --- | --- |
| A01 Broken Access Control | Automated server tests cover membership/actor authorization, host-only controls, spectator privacy, private projections, and durable command authority. Physical-network policy remains a release gate. |
| A02 Cryptographic Failures | Disposable exact-loopback TLS, certificate validation, hashed-at-rest credentials, and protected secret material are tested. Production certificate custody and installed-device pinning are not cleared. |
| A03 Injection | Runtime SQL is parameterized; protocol, query, body-depth, payload, and operator-argument bounds are tested. |
| A04 Insecure Design | The server owns canonical state and actor identity; private AI/card boundaries, idempotent receipts, uncertain-command retry, restart recovery, and transactional rollback are tested. |
| A05 Security Misconfiguration | Exact-Origin CORS, hardening headers, request/rate/timeout/queue bounds, TLS-only transport, and fail-closed LAN configuration are tested. Real host, firewall, router, and IPv6 posture remain unverified. |
| A06 Vulnerable and Outdated Components | The fresh post-geography audit reports **47 high affected-package records**, 0 critical/moderate/low, still rooted in the two upstream `braces` and `node-forge` advisory chains. The increased affected-record count reflects the current installed dependency graph; it is not a clean audit and remains a release gate. |
| A07 Identification and Authentication Failures | Pairing, hashed credentials, session expiry/revocation, and authenticated HTTP/WSS paths are tested. Real-device credential lifecycle remains pending. |
| A08 Software and Data Integrity Failures | State validation, migrations, atomic snapshots/events/receipts, replay collision handling, rollback, typechecks, and locked test/build inputs are covered. Publisher signing and distributed-artifact verification remain pending. |
| A09 Security Logging and Monitoring Failures | Redaction tests cover tokens, room codes, and canonical/private state in structured logs. Centralized protected logging, monitoring, and alerting remain operations gates. |
| A10 Server-Side Request Forgery | No server-side outbound fetch feature is added; client networking is restricted to canonical numeric private/loopback IPv4 with no DNS, proxy, redirect, or credential-in-URL fallback. Physical routed-subnet behavior remains unverified. |

The 62-test server pass specifically verifies an accepted exact configured-origin CORS preflight with `Authorization`/`Content-Type` and `GET, POST, PUT`; valid query handling; rejection of credential, unknown, duplicated, and malformed query parameters; rejection of URL session tokens; and HTTP 403 rejection of wrong or duplicate `Origin` headers. These tests support the scoped A01/A05/A07 findings only; they do not waive A06 advisories or grant blanket deployment clearance.

## Remaining release gates

Two installed physical phones and a real two-device household-LAN run remain required, including intended-subnet success, denied-network behavior, certificate/pin failures, background/resume/cancellation, and disconnected-internet play. The later exact-loopback geography runner now supplies clean phone/tablet card-art and three-map screenshot evidence, but it does not resolve the earlier lifecycle invocation's separate exit-2 record. The 47 high affected-package records must be resolved or receive separate release disposition. Signing, distribution, production-host/firewall review, merge, deployment, and release approval remain outside this verification. Browser, loopback, and software-tournament evidence do not imply any of those gates passed.

## Longer matched-seed comparison

The subsequent 12,000-action, three-seed full profile pairs Atlas and Meridian
on the same numeric seeds, openers and level rotations: 1,290 games, with
613/645 Atlas and 624/645 Meridian games completed. All 53 capped games remain
censored; one Meridian game has a long no-ownership-change window.
The detailed completion distributions, region occupancy, setup/opener limits,
and raw evidence are in [the comparative report](capture-globe-meridian-balance.md).
