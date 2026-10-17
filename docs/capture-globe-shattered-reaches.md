# Shattered Reaches v1: approved geography integration evidence

## Result and compatibility

`shattered-reaches-v1` is a new 48-territory Capture the Globe map identity.
It is offered for new offline and household-LAN matches without aliasing or
mutating `globe`, `archipelago`, `ringlands`, `ringlands-v2`, `ringlands-v3`,
or `meridian-reach-v1`. Existing schema-1 saves, historical territory-card
IDs, rematches, and canonical server states therefore retain their original
map identity and geometry.

The new ID is registered in shared rules and validation, save decoding, the
offline and LAN selectors, multiplayer projection validation, server adapters,
AI setup, 2–8-seat setup, rematch-compatible state construction, browser QA,
and the paired tournament harness. The three Ringlands IDs remain restore-only;
Atlas Front, Far Archipelagos, Meridian Reach, and Shattered Reaches are the
four new-match choices.

## Immutable approved source and license

The source is Jon-approved `candidate-03-shattered-reaches`, seed `918273645`,
template `shattered`, generated from Azgaar Fantasy Map Generator package
1.114.1/runtime 1.114.2 at pinned commit
`df28d5bc781614ec97fa6165337239b2ec011966`.

- Portable geography SHA-256:
  `974cf0603b0fa990663a19e80fdc502058686991bffa5daa8996733014c3f8c6`.
- Approved landform SHA-256:
  `aa45a68040591d898c7d531f7ba805b2ecc696c20bf68409bf67cc331d0649be`.
- Upstream `renderPath` collection SHA-256:
  `0e53ccb1a619a53ecf9e46fe1cf8ad5d528e9493741254a7e268e249fcf45785`.
- Local layout SHA-256:
  `44c9f62365d1303250523ddf49a765f61d2f0270a91bd756d261a0deb21ef199`.

Azgaar attribution and the complete MIT license are preserved in
`authoring/capture-globe-azgaar/NOTICE.md`,
`authoring/capture-globe-azgaar/LICENSE-AZGAAAR-FMG.txt`, and the repository
third-party notices. No upstream runtime source or private checkout is bundled
into the application.

## Curves, fit, and exact land union

The generator reads the approved export's actual SVG `M`/`C`/`Z` coast paths.
It adaptively subdivides each cubic until accepted flatness is at most 0.04
source units, or 0.028571429 game units after one uniform 5/7 scale. All
26,258 sampled points are retained through the canonical 0.001 precision grid.
The 1400×700 2:1 source fits without warping into the 1000×620 game frame at
content bounds `[0, 60, 1000, 560]`.

Lake feature paths are subtracted and lake islands restored before political
clipping. The result retains 82 land components and 55 holes. Every territory
is intersected/reconciled against that sampled curved union; the generated
territory union has exactly zero overlap, gap, excess, and symmetric-difference
area. Tiny unseeded islands attach to the nearest territory as multipolygon
parts rather than gaining invented bridges.

The game-geometry SHA-256 is
`60b701c4d0e54586e2871d938186be5f212fe698d1b284449f6d81ba96a1311d`.
The emitted artifact has 32,713 coordinates, with at most 1,964 in one
territory. Every marker is strictly interior; minimum boundary clearance is
6.287 game units and minimum center separation is 29.163.

The 2000×1240 ImageMagick comparison rasterizes the original cubic paths and
the emitted sampled union independently. Raw antialias-sensitive AE is
22,453/2,480,000 pixels; at 8% pixel fuzz only 2 pixels differ
(`8.06e-7`). The generator rejects a visible ratio above `1e-5`.

![Generated territory checkpoint retaining the approved silhouette, holes, and islands](assets/capture-globe/shattered-reaches-v1/geometry-checkpoint.png)

The checkpoint SHA-256 is
`473bc571416596049c7f695741429b76b23debd5709dbc24e599ec14893866aa`;
the amplified difference image SHA-256 is
`9e0153cdee5c6821e42323d37e8357380c086ec40ef5d02c0356ef0fe05f0fcc`.

## Terrain partition and measured graph

The approved packed graph contributes 17,681 land cells, reciprocal packed-cell
adjacency, elevation, and terrain. Deterministic farthest terrain seeds and
weighted Dijkstra growth produce 48 connected organic territories. The
weights penalize abrupt elevation and terrain changes; no row, band, radial,
or fan subdivision is used. The political graph is frozen at SHA-256
`b6ea9aab70b06e18a74b586f170e2f5a02b42d72a5112ecae98c05bac2977a22`.

The normalized union produces 77 land adjacencies from positive shared
boundary (minimum gameplay threshold 0.01). Thirteen separately identified
water routes are added: eight useful connections for four seeded offshore
features and five minimal strait links needed to remove leaf territories.
Every route has zero shared land boundary and its center-to-center line crosses
actual water. The complete 90-edge graph is connected, has no bridge, and has
one articulation (`aurelian-9`); mean path length is 4.150709 and diameter 9.

The source-cited cartography package was recomputed before comparison. Shattered
falls inside its evidence-derived 40–52 territory, six-to-eight region, and
3.2–4.3 mean-degree design envelope. Its degree variation is wider than the
listed reference graphs, which is disclosed rather than treated as a fairness
result.

| Dataset | Territories / regions / edges | Degree mean / median / population SD | Min–max | Articulations / bridges | Mean path / diameter |
| --- | ---: | ---: | ---: | ---: | ---: |
| Shattered Reaches | 48 / 7 / 90 | 3.750000 / 3 / 1.613743 | 2–7 | 1 / 0 | 4.150709 / 9 |
| Classic standard | 42 / 6 / 83 | 3.952381 / 4 / 1.214052 | 2–6 | 2 / 1 | 4.091754 / 10 |
| Godstorm surface (qualified) | 42 / 6 / 69 | 3.285714 / 3 / 0.907265 | 1–5 | 1 / 1 | 4.188153 / 9 |
| 2210 Earth | 55 / 11 / 103 | 3.745455 / 4 / 1.337816 | 2–7 | 0 / 0 | 4.116498 / 9 |
| LOTR community / independent | 64 / 9 / 102 or 101 | 3.187500 / 3 / 1.477699 or 3.156250 / 3 / 1.394394 | 1–7 | 7 or 6 / 7 | 4.561012 or 4.623016 / 10 |

Seven connected regions are graph-grown after territory construction. Their
sizes 12/9/7/6/5/5/4 have mean/median/population SD
6.857143/6/2.587253. Bonuses are reviewed hypotheses informed by size and
frontier burden, not guaranteed values:

| Region | Size | Bonus | Bonus / territory | Internal edges | External edges | Boundary territories |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Aurelian Reach | 12 | +7 | 0.583333 | 18 | 5 | 3 |
| Vesper March | 9 | +5 | 0.555556 | 10 | 19 | 8 |
| Glassmere | 7 | +4 | 0.571429 | 10 | 4 | 2 |
| Cinder Vale | 6 | +4 | 0.666667 | 5 | 11 | 6 |
| Thornwake | 5 | +3 | 0.600000 | 6 | 7 | 3 |
| Skyrend | 5 | +3 | 0.600000 | 6 | 6 | 3 |
| Pale Shoals | 4 | +3 | 0.750000 | 5 | 8 | 3 |

## Real-app visual checkpoint

The early existing QA runner completed real exported-app journeys at 320×640
and 1024×768 before the expensive geometry/tests/simulation phases. It produced
before/after full-page and component captures for all exposed maps, selected
and zoomed Shattered views, card-art captures, and a result manifest reporting
all 48 controls, touch selection, two-contact pinch, one-contact pan, wheel,
Fit/Reset, 2/8-seat setup, and no captured browser errors.

Those checkpoint artifacts remain under
`/tmp/capture-globe-shattered-evidence/checkpoint/`. The manifest SHA-256 is
`9ac5445d771fbef66f88f9837cf943365732ece571743bc45a17bfcff692b008`;
the Shattered full phone/tablet hashes are respectively
`2c510935ef2eb30e2d8d5f5317509e70a95505371d8331ce1e7ac399153fbe7e`
and `054e25c40c295daf44891d67426f37346f0d344e5b5b36ee6c8ae70ff79266b3`.
Original-resolution inspection confirms the approved western crescent,
northern island systems, central lakes/straits, eastern lobes, tiny islands,
and sparse dashed sea routes remain recognizable at Fit and zoom.

A supervising host also completed two post-export journeys under
`/tmp/capture-globe-shattered-evidence/final-host/`; its manifest has the same
SHA-256 and reports no browser errors. The final-host Shattered full
phone/tablet hashes are
`4335d2d2232f56a3933ce641bd9d48af5864fbd93c87a0142b413a289fbb9d16`
and `d5b84d2645ff934557b1e6def596c7612d4bd24ab7aa9b4f2a74983c8c7177de`.
The phone normal-fit, tablet normal-fit, phone selected, and tablet zoom
captures were inspected at original resolution. Pinch and pan preserve the
selected territory without deploying troops.

After that host run, the browser QA source was made additive by retaining the
same selection/pinch/pan/fit path for historical Meridian as well as
Shattered. This harness-only change does not alter app runtime, but a final
current-tree host rerun remains required. The restricted sandbox cannot run
it: loopback listener readiness and direct Chromium startup fail on sandbox
socket operations. This software evidence is not installed-device or
physical-network evidence.

## Matched-seed software simulation

The full existing paired harness compared Meridian Reach and Shattered Reaches
using the same numeric seeds, every seat count 2–8, every opener, five cyclic
level placements, and all two-level assignment/opener comparisons. It ran
1,290 games at a 12,000-action horizon: 1,256 completed and 34 stayed censored
(33 still changing ownership at the cap, one long no-conquest window, and zero
policy-stopped games). Every AI run remained inside its declared budget;
maximum observed run size was 64 actions.

| Map | Completed / 645 | Censored | Completed-game actions p50 / p95 / max |
| --- | ---: | ---: | ---: |
| Meridian Reach | 624 / 645 | 21 | 1,286 / 5,812 / 11,689 |
| Shattered Reaches | 632 / 645 | 13 | 1,496 / 5,663 / 10,898 |

Shattered completion by seat count was 30/30, 45/45, 59/60, 73/75,
89/90, 103/105, and 113/120 for 2 through 8 seats. Its all-game action p50/p95
were 1,549/6,670. Across both maps, adjacent higher-level results were 24–0
(Cautious over Novice), 23–1 (Tactical over Cautious), 16–7 with one censored
(Strategic over Tactical), and 17–7 (Expert over Strategic).

Shattered region capture/break totals and hold-runs-per-capture were:
Aurelian 2014/1352/7.746; Vesper 3271/2631/4.816; Glassmere
4186/3178/6.196; Cinder 3887/3168/5.268; Thornwake 4052/3136/8.178;
Skyrend 3428/2517/10.875; and Shoals 8788/5337/4.619. These observations
expose distinct region behavior but do not validate bonuses or establish
balance.

Only three setup seeds per map/case are independently selected. Opener,
level-placement, and seat-assignment repetitions sharing a seed are paired and
correlated. Completion intervals and strength/region results are descriptive
software evidence—not independent trials, universal fairness, Elo, monotonic
policy proof, human-play evidence, or proof that region bonuses are optimal.
Raw and compact artifacts are
`/tmp/capture-globe-shattered-paired-12000.json` (SHA-256
`d1f0a7672b06087583b50fa35354258bb29aa72b7b661049bb9da5ccf440b8ad`)
and `/tmp/capture-globe-shattered-paired-12000-summary.json` (SHA-256
`b4f899008b00180d52fc5eaedf630cd2ac304f12f3f93700e2d7c1b7215ec8d8`).

## Scoped OWASP Top 10:2025 review

The current official [OWASP Top 10:2025](https://top10.owasp.org/2025/0x00_2025-Introduction/)
is an awareness baseline, not a claim of complete security coverage. This
increment's scoped disposition is:

| Category | Shattered increment disposition |
| --- | --- |
| A01 Broken Access Control | No authority boundary changed. The server continues to derive actors from authenticated room membership and emits private projections. A supervising-host database run passed the Shattered persistence/projection case; the complete matrix rerun after isolating the additive client test is pending. |
| A02 Security Misconfiguration | No listener, CORS, TLS, service, firewall, environment, or credential setting changed. The failed loopback/browser attempt is recorded rather than bypassed. |
| A03 Software Supply Chain Failures | No package or lockfile changed. Approved Azgaar input is commit/hash pinned and MIT notices are preserved. A fresh registry audit failed with `EAI_AGAIN`; previously documented inherited advisories remain an open release gate, not a pass. |
| A04 Cryptographic Failures | No cryptographic, certificate, token, secret, or storage code changed. Existing production custody/device-pin gates remain open. |
| A05 Injection | Runtime map data is a generated local TypeScript constant. The authoring tool reads fixed repository files and invokes ImageMagick with argument arrays; no user string becomes SQL, shell, SVG markup, or a network target at runtime. |
| A06 Insecure Design | A new immutable map ID avoids save confusion; adjacency is normalized, routes are explicit, AI is bounded, and 2–8 setup is tested. Simulation limits are disclosed; no fairness guarantee is inferred. |
| A07 Authentication Failures | Pairing/session behavior is unchanged. LAN map selection travels through the existing authenticated room-creation path; real-device credential lifecycle remains pending. |
| A08 Software or Data Integrity Failures | Candidate, source commit, input, landform, render paths, layout, geometry, and graph are hashed. A second full generation matched bytes, and independent tests reconstruct the exact union and topology. |
| A09 Security Logging and Alerting Failures | No logging or alerting behavior changed. Existing redaction controls remain in scope; centralized protected monitoring/alerting remains an operations gate. |
| A10 Mishandling of Exceptional Conditions | Source drift, malformed packed arrays, invalid/disconnected geometry, non-water routes, unreachable controls, visible coast drift, unknown map IDs, and nonfinite generated data fail closed. PostgreSQL/chown, registry-network, and browser restrictions are reported as blocked gates rather than converted to success. |

## Reproduction and remaining gates

Regeneration and focused commands are in the
[authoring README](../packages/game-capture-globe/authoring/README.md). Current
source passes deterministic generation, 8 focused authoring tests, 9 research
tests, the seven-map root tournament contract, all workspace typechecks, 73
mobile/package suites with 1,289 tests plus the added focused LAN selector
test, server adapter tests, web export, and Android export.

The full PostgreSQL server matrix cannot prepare its disposable cluster here
because the filesystem rejects `chown` with `EINVAL`. The supervising-host
matrix passed 63/64 before a test-only stale-navigation failure; the failing
historical client flow was restored and Shattered room creation moved into an
independent test, which passes typecheck/build and an isolated fake-transport
contract. The supervising host must rerun all 65 current tests. Final browser QA also
needs a host rerun after the additive Meridian harness edit because this
sandbox cannot bind loopback or start Chromium. A fresh npm advisory query
cannot resolve the registry. Installed Android devices,
physical household LAN, signing, distribution, main merge, deployment, and
release remain outside this evidence.

## Supervising host verification (2026-10-17)

The unrestricted host supersedes the sandbox-only blockers above: all-workspace typecheck passed, web and Android exports passed, and the complete isolated PostgreSQL server matrix passed **64/64** after fixing the additive test's missing `leaveScreen()` between room creations. No production service was changed. Actual phone/tablet browser screenshot/gesture smoke passed; repository screenshots and manifests are under `docs/assets/capture-globe/shattered-reaches-v1/` and `evidence/capture-globe-shattered/`.

An additional paired Atlas Front versus Shattered run used the same full three-independent-seed, all-2–8-player, 12,000-action profile: **1,245/1,290 completed, 45 censored**, all still changing at cap. Its per-map/count summary is retained alongside the Meridian comparison; these samples are not universal fairness evidence.

The broader authoritative browser lifecycle exercised offline/LAN deployment, trade, fortify, attack, occupy, elimination, victory and rematch and printed its successful journey summary, but its test runner **timed out at 900 seconds during completion/cleanup**, cancelling the test. It is not counted as a passing lifecycle gate; the exact host log is retained in `evidence/capture-globe-shattered/lifecycle-timeout.log`. Physical Android/household LAN, signing and dependency release gates remain open. No main merge or deployment is authorized.

Final current-tree rerun: both phone/tablet real browser journeys passed after the additive historical Meridian gesture coverage change (`browser-current-tree.json`); final complete mobile run passed **73 suites / 1,291 tests**. The lifecycle cleanup timeout remains an explicit independent limitation, not erased by these passes.
