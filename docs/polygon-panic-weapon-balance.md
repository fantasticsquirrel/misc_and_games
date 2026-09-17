# Polygon Panic weapon balance check — 2026-09-17

Historical scope: released 0.1.10 (`621f222`) versus combat-readability commit `81b7532`. The later [level-100 retuning](polygon-panic-campaign-evolution.md) supersedes the enemy/economy assumptions below; [cap-response measurements](polygon-panic-cap-response.md) quantify the remaining firing losses. This is a repeatable firing-range and reward-model audit, **not organic Campaign completion, survival balance or native-device performance proof**. See the [active tracker](polygon-panic-campaign-evolution.md).

## Fixed mechanical problems

- **Rapid/Pulse overlap:** released base Pulse and Rapid fire every 120/240 ms. Every base Rapid emission coincided with Pulse at the same position, velocity and radius; both rendered as cream circles. Rapid already dealt additional damage. The candidate keeps the clocks/damage but moves Rapid to a 10-unit parallel muzzle lane (reversed near edges) and paints its body cyan/narrow even with reduced effects.
- **Full arsenal deletes its own range:** the 96-shot cap evicted existing shots whenever another family fired. Against a stationary 10-HP Juggernaut 240 world units away, the maxed arsenal delivered **0 damage in 12.8 seconds**, while admitting 14,186 shots and evicting 14,090. Emission-count-only tests missed this.
- The candidate preserves in-flight shots, reserves at least a whole volley for each projectile family, and allocates spare capacity by offered projectile rate. At saturation it skips whole scheduled volleys, retaining independent clocks and all spread/Nova sectors. No cap increase, catch-up burst, damage buff or save migration. The same tank fixture delivers **570 damage / 12.8 s (44.53 HP/s)**, with zero cap evictions. Tests separately retain every projectile family to its useful reach and exercise its real collision.

## Other balance findings — tuning not silently applied

- All **66** speed/count combinations satisfy the contract: 11 families × speed ranks 0/6/10 × count ranks 0/5. Add-ons begin at quarter Arcade cadence, match at rank 6 and reach twice Arcade at rank 10. Pulse remains 120→72→40 ms at those ranks. Rapid is intentionally slower than Pulse when first unlocked, not a global Campaign haste buff.
- Count upgrades buy coverage rather than guaranteed single-target damage: widening/re-spacing a fan can remove its centerline or move shots off a narrow target. At speed rank 6, released Pulse count-rank 2→3 reduces the fixed midrange tank result from 40.55→27.03 HP/s; Rocket similarly falls 26.25→17.50. No damage/cost changes were made from one aim/target geometry alone. A future tuning option is preserving existing aim lanes when adding shots, then retesting broad targets.
- **Saturation remains a real tradeoff:** a mobile cap cannot deliver every configured maximum-rate projectile simultaneously. The fix prevents vanished range and family starvation, but does not promise monotonic single-target DPS for every crowded loadout upgrade. Close-range output can be lower than the old aggressive eviction policy, since fast families can no longer continually replace travelling shots.
- Spin Laser hits for **2 in Arcade, 1 in Campaign**. This is a real difference, but Campaign upgrade copy already promises damage 1; changing it would be a balance decision, not repairing a violated contract. Matching cadence alone does not mean equal damage.
- Arc is local chain damage, Orbitals are near-player contact defense, Spin Laser has a 150-unit ray, Rocket rewards clusters, and Nova/Scatter trade focused output for area coverage. Zero damage from a short-range family against the 240-unit target is not a firing bug.

## Historical economy after the 25% wave increase (superseded)

All 1,000 Campaign quotas become `ceil(oldCount × 1.25)`; Arcade counts and per-enemy HP/speed/drop rules stay unchanged. Examples: 6→8 at level 1, 20→25 at level 100, 155→194 at level 1000. Integer rounding makes early waves about 33% larger rather than exactly 25%.

- Prices unchanged: Trident unlock 30, Pulse speed rank 1 30, Pulse count rank 1 40, Aegis 55, Rapid 70, Seeker 110, Rocket 150, Spin Laser 190. Full tech tree 55,770 credits.
- The existing expected-credit helper gives level-10 cumulative credits **35.44→46.70** and level-30 **131.99→171.81**. It omits bonus Prism-splinter deaths; do not present it as a full economy forecast.
- A separate 1,000-seed, all-killed/all-collected reward model including Prism splinters gives mean credits through level 30 **161.327→210.173**. Saving without buying, the median first 30 credits moves from level 8 to 6. This ignores player deaths, pickup expiry, live drop-cap pressure, split suppression and earlier purchases. More enemies also accelerate earning; no price increase was hidden inside the wave change.

## Reproduce and interpret

```sh
node qa/polygon-balance.cjs --repo /path/to/check-out --out /tmp/polygon-balance
node qa/verify-balance.cjs /tmp/polygon-balance.json
npm test --workspace mobile -- --runTestsByPath src/games/kaleidrift/engine.campaign.test.ts
GAME_HUB_COMBAT_EVIDENCE=/tmp/polygon-combat npm run export:web
GAME_HUB_COMBAT_EVIDENCE=/tmp/polygon-combat node qa/combat-readability.cjs
```

The audit transpiles real local TypeScript in memory with observation wrappers. It runs **792 main fixtures + 374 marginal-upgrade fixtures**, plus repeatability/cap/parity controls: isolated family attribution, stock Pulse+family, full arsenal; stationary tanks, clusters and spread targets at 60/240 units; fixed +X aim and 8-ms steps. Natural HP/radii/collision apply, enemies have speed zero and are replaced on the next step after death with new IDs. Long-lived rays/piercers can hit replacement IDs; this is firing-range throughput, not live-wave DPS. First-kill times avoid that replacement effect.

The uncapped scratch control is diagnostic only and never changes source. Hashes bind the production modules, which must remain unchanged during execution; observer anchors fail closed on code drift. Repeat runs and instrumented/uninstrumented final state match. Shot-call counters exclude volleys rejected before `addShot`; use **delivered HP** and retention tests, not attempted/admitted counts, as the balance signal.

Raw baseline/candidate JSON and full matrices: `/tmp/polygon-balance-audit/results/{baseline,candidate}.{json,md}`. The generated *projected* columns apply another 25% to the current checkout; when reviewing this already-increased candidate, use its **current** columns, not a second projection. Native input/visibility and a real survival/progression playtest remain unverified.
