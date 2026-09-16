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

- [ ] Campaign model: complete family parity, independent upgrades, costs/caps/validation and all 1,000 level specs; RED/GREEN tests.
- [ ] Combat: simultaneous primary and all unlocked families with independent cadence, count effects, bounded simulation; RED/GREEN tests.
- [ ] Enemies: staged probabilities, durable types, movement and rare ranged hazards in both modes; RED/GREEN tests.
- [ ] Persistence: one-time v4 Campaign-only reset, write ordering, restart roundtrip and error handling; RED/GREEN tests.
- [ ] UI: additive Armory, visible count/rate values, 1,000-level copy, two-step reset, enemy/projectile rendering; RED/GREEN tests.
- [ ] Full tests, typecheck, dependency check, local web preview and responsive browser journeys at final revision.
- [ ] Spec review, then code-quality review at exact candidate, findings resolved.

## Deferred / unavailable

- [ ] Native installed-device touch/background/Back verification (requires device).
- [ ] APK rebuild/signing/version bump/install (explicitly deferred by user).
- [ ] Main merge/publication (not authorized).
