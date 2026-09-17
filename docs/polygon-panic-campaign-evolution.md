# Polygon Panic Campaign evolution

Active tracker for this change; `implementation-plan.md` is the historical hub foundation, not this change's acceptance checklist.

## Scope and release boundary

Canonical base: `a01b918d61e000b29d4a08a30319f2e3913a1bd7` (Android 0.1.9 / 10). Work on `feat/polygon-panic-campaign-evolution`. User explicitly requests source implementation now, **no APK rebuild**, no merge, no publish. Release metadata stays unchanged until a later release request.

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

## Deferred / unavailable

- [ ] Native installed-device touch/background/Back verification (requires device).
- [ ] APK rebuild/signing/version bump/install (explicitly deferred by user).
- [ ] Main merge/publication (not authorized).

## Evidence and remaining limits

- RED/GREEN exercised for model, reset/migration, Armory, enemy movement/ranged combat, volley patterns and concurrent combat. First enemy lane timed out; its source was recovered and completed before integration.
- `npm run typecheck`, `CI=1 npm test`, `git diff --check`: 25 Jest suites / 425 tests and 10 repository tests pass on Node 22.22.0. Final-candidate log: `/tmp/polygon-campaign-evolution-final-tests.log`.
- `npm run check:expo`, `npm run export:web` and Playwright `npm run test:tablet`: pass. Eight hub viewports, including five Polygon Panic journeys for additive Armory purchases, reset confirmations/cancellation/persistence, pause/resume and dual touch. No captured page errors. Evidence: `/tmp/polygon-campaign-evolution-evidence/`.
- Twelve enemy types total. New Bouncer, Weaver, Charger, Sentinel and Juggernaut. Hex / Bastion / Juggernaut withstand 3 / 5 / 10 base hits. Sentinels have at most 3% spawn weight and two alive; 700 ms warnings precede fixed-direction shots, capped at 32 with 5-second expiry.
- Final integrated spec PASS (`deleg_4f00b3dd`) followed by quality/security `passed:true` (`deleg_253c4485`), no findings. Both bind to tree `5484a6179fd048dec3445f32ac65bbd6bd07d74b`, committed unchanged as `0b4213c6e1ce152ec5187ceaf01ae0b8423fd28b`; diff SHA-256 `dc4e4b6c92ac02d6992bcca788296cbe13b6abe4df37e336e403d236942a06cd` against `a01b918`.
- Additional seeded max-arsenal browser capture confirms Pulse plus all ten families and eight orbitals; CPU-only stress ran 10,000 fixed steps / 80 simulated seconds with all projectile families observed and the 96-shot cap intact. This is fixture evidence, not an organic playthrough or device performance result. Evidence JSON: `arsenal-stress.json`.
- Dependencies unchanged. Audit has no high/critical findings; 10 moderate transitive Expo/uuid advisories remain. Breaking Expo downgrade suggested by `npm audit fix --force` was not applied.
- No APK/EAS/native rebuild, no metadata bump, no merge or publication. Installed Android behavior remains unverified.
