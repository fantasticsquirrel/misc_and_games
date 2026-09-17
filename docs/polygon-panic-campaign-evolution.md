# Polygon Panic Campaign evolution

Active tracker for the Campaign evolution and combat follow-up; `implementation-plan.md` is the historical hub foundation, not this change's acceptance checklist.

## PIN-gated performance sandbox (active follow-up)

Base: local reviewed `bf3e4a1`; branch `feat/polygon-panic-debug-sandbox`. This implements a diagnostic mode, not a new normal-play cap or a release. Earlier cap-response data remains historical evidence.

- [x] Pause → Debug mode → exact four-digit PIN `1337` → configuration menu; no durable unlock/PIN storage. Visible Back and validation errors.
- [x] Adjustable integer projectile limit 68–4096, default 96, with comparison presets. Minimum accommodates a complete maxed arsenal volley; the upper bound is an experimental input guard, **not** a measured safe-device capacity. Normal modes remain at 96.
- [x] Fresh isolated run: all eleven weapons at count 5/speed 10, max shield; same firing/admission/rendering policy with the selected cap. No score, credits, drops, Campaign progress, or save writes from debug play.
- [x] One moving Glint every 500 ms of simulation time (two per second), no wave transitions/splits. Normal 28-live-enemy guard stays visible; replace the oldest at capacity instead of silently stalling spawns. Invulnerable player allows sustained profiling; clearly label this diagnostic difference.
- [x] Reachable Exit to debug menu during play and pause; change limit/restart from that menu. Clear touches and invalidate old frame callbacks on every transition; background pauses, foreground does not auto-resume; native modal blur cannot open overlapping dialogs.
- [x] Debug HUD: animation-callback FPS/frame milliseconds (not GPU/native frame proof), live shots/selected limit, live enemies/28, cumulative spawned enemies and simulation elapsed time. Sampling excludes menu/pause gaps.
- [x] RED→GREEN engine, validation, menu, persistence/lifecycle and telemetry tests: initial full suite 562 Jest tests / 30 suites plus 10 repository checks; typecheck, Expo checks and Android/web exports pass. Browser debug journeys at four viewports prove PIN/input validation, caps 96/384, maxed weapons, pause/menu return, no save changes and relocking; eight existing tablet layouts pass. Logs: `/tmp/polygon-debug-{full-tests,expo,android,web,browser,tablet}.log`; screenshots/readbacks `/tmp/polygon-debug-browser/`.
- [x] Initial spec review found that debug Pause → Settings still wrote the real save. RED reproduced three settings writes; the fix keeps effects/contrast/stick changes temporary across debug runs and restores normal settings on leaving. Eight Screen debug tests and the four-layout browser settings/save-readback journey pass; final full gates rerun on this corrected candidate. Remediation evidence: `/tmp/polygon-debug-settings-{red,green}.log`, `/tmp/polygon-debug-remediation-browser/`.
- Immutable spec then quality review is a final commit gate; verdicts are stored outside the candidate tree in `/tmp/polygon-debug-{spec,quality}-review.json`. Browser timing is **not** an installed-device performance result.
- [x] Owner authorized merge and a rebuilt APK. Feature PR #10 is merged with green PR CI; release metadata selects 0.1.11 / Android 12 after checking provider history. Final canonical-main CI, provider build and signed-artifact receipts are recorded externally to keep the release source immutable.
- [ ] Installed-device performance gate: no connected Android device. Browser timing is not a native benchmark or a safe-cap claim.

## Level-100 retuning and cap-response follow-up (2026-09-17)

Supersedes the earlier 25%-increase curve below, on top of local verified commit `81b7532`. No merge, push, APK rebuild, metadata/save change or further projectile-policy change is authorized in this follow-up.

- [x] Keep level 1 at 8; reach **40 total enemies at level 100** and continue the same linear slope: `8 + floor((level - 1) × 32 / 99)`. Milestones: 25→15, 50→23, 75→31, 100→40, 200→72, 500→169, 1000→330 enemies.
- [x] Count Campaign Prism children against remaining spawn budget, rather than adding extra enemies. Splits produce up to two children only while quota/live capacity remains; at quota exhaustion none are added. Arcade keeps its previous extra two-child behavior. Real engine bookkeeping tests clear Prism-heavy waves to prove total counts and bounded nonnegative quotas.
- [x] Cap measurements are analysis only: the 96-shot cap, per-family admission, firing rates, damage and projectile renderer are unchanged from `81b7532`. See [response measurements](polygon-panic-cap-response.md). The observed lost volleys/reversal delays make the current policy unsuitable as a fully upgraded firing-rate guarantee; no higher cap is claimed safe on native devices.
- Verification: expected RED captured for the old curve and unbudgeted splitting; full current tests/typecheck and immutable exact-source review gate the next local commit. Their logs/verdict live outside this tree.
- Release remains unmerged/unbuilt; previous browser/native limitations still apply. Earlier economy numbers below are historical, not projections for this steeper total-including-splits curve.

## Combat follow-up (historical, before level-100 retuning)

Base: released 0.1.10 / Android 11, `621f2221313a036b5f32cf0f1a2d9f73ef5475c8` (PRs #8/#9 merged; EAS build `76c3d1a8-5765-4ee5-8623-b975d6d85b55`, downloaded/signature/version/runtime verified). The earlier release authorization is fulfilled. This new slice stays on `fix/polygon-panic-combat-readability`; no new merge/APK authorization, metadata bump or save reset.

- [x] Reproduce overlapping Rapid/Pulse shots; retain independent clocks and additive damage, separate Rapid's lane and use cyan narrow bodies in full/reduced effects.
- [x] Yellow Bouncers are pentagons in both modes, including at one remaining HP; round yellow coins remain loot. Audit all enemy colors/shapes. Native View geometry, no dependency or web-only clipping.
- [x] Every Campaign level uses `ceil(previous enemy count × 1.25)`; Arcade waves and enemy durability/speed/drop probabilities unchanged. First level 6→8, level 100 20→25, level 1000 155→194. Integer rounding exceeds 25% slightly when needed.
- [x] Fix and measure the demonstrated full-arsenal projectile-cap range regression. Keep the 96-shot limit without deleting in-flight projectiles or starving later families.
- [x] Rerun deterministic all-family balance audit; [findings, tradeoffs and reproduction](polygon-panic-weapon-balance.md). 792 main fixtures plus 374 marginal fixtures, all 66 spec contracts pass; no in-flight cap evictions.
- [x] Full local gate: 479 Jest tests / 27 suites plus 10 repository checks, typecheck, Expo compatibility, Android/web exports, 8 tablet layouts and 6 full/reduced combat browser cases. Evidence: `/tmp/polygon-combat-{full-tests.log,tablet-evidence,final-evidence}`.
- Independent immutable quality/spec review is the required pre-commit gate; the exact-tree verdict is stored outside the source tree at `/tmp/polygon-combat-review.json` so the reviewed tree stays frozen.
- Native installed-device and organic survival/progression balance remain environment/playtest gates, not simulated-test claims.

## Original scope and release boundary (historical)

Canonical base: `a01b918d61e000b29d4a08a30319f2e3913a1bd7` (Android 0.1.9 / 10). Work on `feat/polygon-panic-campaign-evolution`. The initial source-only hold was superseded on 2026-09-17: the user explicitly authorized the Armory UI recommendations, push/main merge and a rebuilt APK with its download link. No Play Store publication is requested. Release metadata will advance in a separate release PR after the feature merge.

- Main Pulse stays active; ten Arcade offensive families unlock permanently alongside it. Shield stays defensive.
- Each weapon (including Pulse) has five count upgrades and ten independent fire-rate upgrades. Counts mean bullets, rays, chain links or satellites as appropriate. Unlocked add-ons start at one quarter Arcade frequency, reach Arcade cadence at rank 6, and can exceed it by rank 10. Main gun begins with one shot. No temporary Campaign drops.
- 1,000 finite Campaign levels with progressive bounded pressure, staged enemy variety and a tuned earn/spend curve.
- Both modes gain rare telegraphed ranged attackers, enemies with 3/5/10 base-hit durability, non-homing wall-bouncers and distinct movement patterns. New threats appear progressively, not in the opening wave. Enemy projectiles are bounded, visible, collide with player/shield, freeze while paused, and cannot leak across reset/wave transitions.
- Manual Campaign reset requires two distinct affirmative confirmations, cancellation/Back is safe, and stale simulation callbacks cannot restore cleared progress.
- Save schema v4 at the unchanged `little-game-hub:v1` key resets only old Campaign credits, unlocks, ranks and level once. Preserve all best scores, 2048 progress and settings. Subsequent v4 loads preserve new Campaign progress.
- Preserve Armory Android modal-blur handling, centered arena, Pause/Resume, independent sticks, background pause/no auto-resume, bounded Seeker and Arc ranges, and Aegis.

## Implementation / local acceptance

- [x] Campaign model: complete family parity, independent upgrades, costs/caps/validation and all 1,000 level specs; RED/GREEN tests.
- [x] Combat: simultaneous primary and all unlocked families with independent cadence, count effects, bounded simulation; RED/GREEN tests.
- [x] Enemies: staged probabilities, durable types, movement and rare ranged hazards in both modes; RED/GREEN tests.
- [x] Persistence: one-time v4 Campaign-only reset, write ordering, restart roundtrip and error handling; RED/GREEN tests.
- [x] UI: additive Armory, visible count/rate values, 1,000-level copy, two-step reset, enemy/projectile rendering; RED/GREEN tests.
- [x] Full tests, typecheck, Expo dependency check, local web preview and responsive browser journeys at integrated candidate (rerun after any correction).
- [x] Spec review, then code-quality review at exact candidate, findings resolved.

## Armory streamlining acceptance

- Group by weapon with independent count/rate rows; show only unlock for locked families and Owned/Maxed states afterward.
- Keep credits and Done visible outside scrolling content; reduce rule copy to one line with expandable mechanics.
- Show current → next purchase effects, correct links/satellites/rays units, rank progress, explicit affordability/prerequisites.
- Landscape selector/detail layout; compact phone expandable cards; clearly reachable Defense section.
- Keep Campaign options separate from ordinary Done and preserve both destructive confirmations, safe Cancel/Back, and lifecycle callbacks.
- Verify real rendered layouts including 320px phones and 640×272 short landscape; full tests, exports and immutable independent review precede merge.

## Release / unavailable evidence

- Native installed-device touch/background/Back verification requires an attached device; none was available at release preflight.
- Feature PR and separate monotonically versioned release PR require green PR/main CI before EAS submission.
- APK completion requires provider-bound source, download, package/version/signer/alignment/runtime-bundle verification and the stable build link. Record final release evidence externally so the built revision stays immutable.
- Play Store publication is out of scope.

## Armory redesign verification

- TDD: old UI failed the grouped-menu regressions; browser RED placed Close at y=6753. New fixed-header/Defense/options browser assertions pass.
- `npm run typecheck`, `CI=1 npm test`, `npm run check:expo`, Android/web exports and `git diff --check` are release gates. The first redesign gate passed 437 Jest tests across 25 suites plus 10 repository checks; rerun logs bind final counts after review corrections.
- Independent UX review identified label-in-name mismatches. The correction preserves visible text in accessible action names and adds regressions; a fresh immutable review of the corrected tree is required, not reuse of the earlier approval.
- Full Playwright suite: all eight viewport sizes pass the new Armory journeys; five also exercise the full Polygon Panic gameplay/reset journey. No captured browser errors. Evidence: `/tmp/polygon-armory-full-evidence/`.
- Additional 390×844 phone render and 640×272 short-landscape inspection confirm pinned Done/credits/sections, grouped stat previews and scrollable bodies. Native installed-device evidence remains unavailable.
- Dependencies unchanged; audit has zero high/critical and ten pre-existing moderate transitive advisories.
- Exact final review and PR/main CI results are retained externally with the release evidence; an earlier Campaign-only review does not approve the changed UI.

## Historical campaign implementation evidence (before Armory redesign)

- RED/GREEN exercised for model, reset/migration, Armory, enemy movement/ranged combat, volley patterns and concurrent combat. First enemy lane timed out; its source was recovered and completed before integration.
- `npm run typecheck`, `CI=1 npm test`, `git diff --check`: 25 Jest suites / 425 tests and 10 repository tests pass on Node 22.22.0. Final-candidate log: `/tmp/polygon-campaign-evolution-final-tests.log`.
- `npm run check:expo`, `npm run export:web` and Playwright `npm run test:tablet`: pass. Eight hub viewports, including five Polygon Panic journeys for additive Armory purchases, reset confirmations/cancellation/persistence, pause/resume and dual touch. No captured page errors. Evidence: `/tmp/polygon-campaign-evolution-evidence/`.
- Twelve enemy types total. New Bouncer, Weaver, Charger, Sentinel and Juggernaut. Hex / Bastion / Juggernaut withstand 3 / 5 / 10 base hits. Sentinels have at most 3% spawn weight and two alive; 700 ms warnings precede fixed-direction shots, capped at 32 with 5-second expiry.
- Final integrated spec PASS (`deleg_4f00b3dd`) followed by quality/security `passed:true` (`deleg_253c4485`), no findings. Both bind to tree `5484a6179fd048dec3445f32ac65bbd6bd07d74b`, committed unchanged as `0b4213c6e1ce152ec5187ceaf01ae0b8423fd28b`; diff SHA-256 `dc4e4b6c92ac02d6992bcca788296cbe13b6abe4df37e336e403d236942a06cd` against `a01b918`.
- Additional seeded max-arsenal browser capture confirms Pulse plus all ten families and eight orbitals; CPU-only stress ran 10,000 fixed steps / 80 simulated seconds with all projectile families observed and the 96-shot cap intact. This is fixture evidence, not an organic playthrough or device performance result. Evidence JSON: `arsenal-stress.json`.
- Dependencies unchanged. Audit has no high/critical findings; 10 moderate transitive Expo/uuid advisories remain. Breaking Expo downgrade suggested by `npm audit fix --force` was not applied.
- No APK/EAS/native rebuild, no metadata bump, no merge or publication. Installed Android behavior remains unverified.
