# Projectile-cap response measurement — 2026-09-17

Measured the unmerged per-family admission policy introduced in `81b7532`, rerun on the subsequent level-100 curve worktree. **No projectile cap, quota, cadence, damage or rendering changes were made for this request.** These are real deterministic engine measurements, not native frame-time tests or organic Campaign balance certification.

## Finding

The limitation is severe at full upgrades. The 96-shot software cap is **not an experimentally established phone hardware limit**. Under the current all-max configuration, its static per-family budgets hold only one complete volley apiece (possibly plus a partial old volley). Pulse has 10 slots for six-shot volleys; Rapid has 11 for six-shot volleys. Old shots still travelling in the previous direction block new emissions even while global capacity is free. In the reference swarm trial only 47 total shots were present at the turn, yet these families could not immediately add another complete volley.

The all-max configured projectile output is approximately **1,109.55 projectiles/second** across nine projectile families. Arc and Orbital are separate effects. A 96-slot pool cannot generally maintain those rates throughout long cross-map flight; changing allocation alone would not remove the underlying capacity problem. This does not establish the capacity or rendering strategy a native device can safely sustain.

## Exact reference trial

Player stationary at board center; all eleven families at speed rank 10/count rank 5; shoot right for exactly 2,000 ms, then aim left. Seed 24 stock, genuinely moving Glints along the left edge, with normal level-100 wave spawning, HP, movement, collision and game-over behavior still enabled. No invulnerability, forced survival, target replenishment or paused enemy motion. The seeded stress pack is additional to the natural wave budget, only inside this test fixture.

During the first second after the turn:

| Weapon | Due volleys | Skipped volleys | Delay to first post-turn volley |
|---|---:|---:|---:|
| Pulse | 25 | 24 | 600 ms |
| Rapid | 34 | 33 | 552 ms |
| Trident | 17 | 14 | 40 ms |
| Seeker | 17 | 15 | 40 ms |
| Rocket | 9 | 8 | 752 ms |
| Spin Laser | 20 | 14 | 152 ms |
| Piercer | 17 | 15 | 40 ms |
| Nova | 5 | 4 | 600 ms |
| Scatter | 17 | 15 | 40 ms |

These are **whole weapon volleys**, not individual projectiles. Skipped ticks are discarded, not queued for later. Pulse misses 14 scheduled opportunities before its first reversed volley; Rapid misses 18. Other weapon families can still fire during those waits. Spin Laser rotates and Nova is radial, so their admission delays are not focused reverse-aim guarantees. Arc and Orbital do not consume projectile slots and have zero cap-skipped activations; their damage remains conditional on nearby targets.

## Not one unlucky firing phase

Twenty reversal times between 2,000 and 2,776 ms per scene/loadout:

- All-max, centered incoming swarm: Pulse wait min/median/max **8/428/624 ms**; Rapid **16/400/592 ms**; Rocket **56/444/880 ms**. All twenty trials survived and observed the complete first post-turn second; that is not a general survival guarantee.
- All-max, near the left edge firing across almost the entire empty board: waits reached **1,184 ms Pulse**, **1,176 ms Rapid**, **1,632 ms Rocket**. This is the long-travel empty-range case, not the swarm fixture. Once reversed toward the nearby edge, subsequent shots leave rapidly, so post-turn aggregate loss can improve despite the initial stall.
- Pulse+Rapid alone, both fully upgraded, sustained fire from center: **53.08%/55.15%** of scheduled Pulse/Rapid volleys were skipped before the turn. The limitation is not confined to owning every weapon.
- Stock starting Pulse: no skipped volleys in these probes. Low-load behavior remains normal.

Stationary-player baseline/Pulse+Rapid live-wave control trials can die before the complete post-turn window; those observations are explicitly censored in raw results and are not used as full-second response guarantees.

## Recommendation and scope

Do not ship this skipping policy as the final guarantee for fully upgraded fire rates. The earlier fix solved disappearing range, not reliable high-output responsiveness. A next design should separate efficient projectile simulation from drawing (pooling/batching and efficient collision checks), establish a measured native performance budget, and test both promised throughput and immediate direction-change response under crowd load. Merely increasing an unbenchmarked constant or reverting to premature live-shot deletion is not a validated solution. No such redesign or cap increase is implemented in this slice.

## Evidence and reproduction

- Parent-run full probe: **320 unique runs**, **186,972 instrumented/uninstrumented per-step state equality checks**, nine projectile families covered, complete-volley admission verified, observed peak **96/96** live shots.
- Instrument due clocks **before** admission; count actual full-volley admissions afterward. Do not use downstream `addShot` calls as attempted volleys. Same RNG/inputs drive an uninstrumented engine and every resulting state must match.
- Source hashes in the JSON matched the measured production files. Four loadouts × four scenes × twenty reversal phases. Per-run events, occupancy, actual durations, early-stop censoring and source/script hashes are retained.
- Durable artifacts: `/root/artifacts/polygon-cap-response/` (`probe.cjs`, `response.json`, `response.md`).

```sh
node /root/artifacts/polygon-cap-response/probe.cjs \
  --repo /tmp/misc-and-games-combat-readability \
  --ref WORKTREE --out /tmp/polygon-cap-recheck/response
```

The probe compiles explicitly selected trusted local TypeScript; it is not an untrusted-code sandbox. Default pinned revision in the script is `81b7532`; pass `--ref WORKTREE` or an explicit commit to measure another revision. Changing the requested source can change wave outcomes; hashes distinguish them.
