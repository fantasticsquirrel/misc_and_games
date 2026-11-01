# Unstable Space remaining gaps

Updated **2026-11-01**. All entries below are **open** unless stated otherwise.
These are questions, not implicit rules. Keep stable IDs when updating them;
close resolved items with a short decision/date and link to the current rule.

## Resolve before a complete playable ruleset

| ID | Gap / decision needed | Evidence and why it matters |
| --- | --- | --- |
| G-01 | Player count, starting player/locations, ship stats and victory scope | `Basic Ship Card` is empty. Define maximum energy, basic tool output, cargo, device-health capacities, footprint capacity and how the five roles use the physical hulls. Confirm the basic gun's permanent/non-permanent status. Identical/asymmetric mode and role focuses are approved, not loadouts. |
| G-02 | Exact orbital trigger and geometry | Is the 18-degree clockwise outer advance once after all players act? That is the current interpretation, not a separate confirmation. Confirm fixed-axis gear assembly/idler population, exact connection tolerance, cross-ring path tests, sun access and route blockers. Mesh-derived ratio is conditional. |
| G-03 | Movement modifiers and minimum cost | Each of two differently named engines reduces energy by one. Decide stacking/minimum without allowing accidental negative-cost moves. Space Folder's second leg is free, but edge cases at intermediate locations and forced events need precise timing. |
| G-04 | Hex installation/exposure details | Confirm hull-boundary handling and connectivity of empty-space paths, whether empty module pockets may be filled, allowed initial placement/category restrictions, fit after swaps. Disabled installed equipment is confirmed to remain damageable and block exposure through its occupied hexes; its abilities remain off and disabled armor cannot intercept. Armor contact is now explicitly a shared hex edge, not a corner. Complete enclosure and exterior-connected exposure are already decided. |
| G-05 | Remaining combat timing and defeat | Exposed target choice, defender selection among functional edge-adjacent armor, one interception roll per hit, and protected armor interception are decided; disabled armor cannot intercept. EMP's disabling effect bypasses interception, but enclosed-target eligibility, its separate kinetic-damage routing and shield interactions still need decisions. Define other disabling effects' interception rules and future different modifiers' combination/bounds. Armor Reinforcement alone uses 1–4 armor / 5–6 target. Loss of excess damage and new targets within the same/later Attack actions are decided. Define range, directional effects, retaliation, shield timing, faction ships and player elimination/recovery. |
| G-06 | Remaining repair/inventory edge cases | Partial installed-device repairs now restore 1/2/3/6 health per iron/titanium/thorium/XM, with unused points lost after repairs. Broken-device fixed recipes restore full health; reinstallation is still required. Decide cancellation/refunds of partial rebuild payments and handling fully rebuilt equipment without a fitting space. Card-slot tracking and operation with at least one device health are source rules; exact markers are unspecified and damage persistence is implied, not explicitly written. Reactivation cost and phase are now settled: energy equal to fixed repair recipe units during opening maintenance, restoring function rather than health. Destroyed and disabled remain distinct. Decide how ownership/one-per-name applies to damaged inventory and replacement purchases. |
| G-07 | Defense replenishment symbol and rates | Energy rates are resolved: hydrogen 2, plasma 4, thorium 7 and XM 10 per resource unit. Define defensive glyph `f` / its restoration. The partial device-health rate conflict is resolved in favor of `Resources` 1/2/3/6. Repairs and energy/defense replenishment share the accepted eight-resource allowance. |
| G-08 | Resource acquisition and trading economy | Define resources per d20 result, planet dice/stock/depletion, legal mining/harvesting sites, roll modifier bounds and timing. Define gold versus money, starting funds, trade prices/spreads/locations and whether the trading-post action consumes one of the three actions. |
| G-09 | Cargo rules | Define loss choice/transfer order on cargo destruction, over-capacity gains, cargo location bookkeeping, exploration-discovery cargo requirements and whether spent repair materials occupy cargo while work is incomplete. Disabled hold cargo remains inaccessible, not destroyed. |
| G-10 | Missions, salvage and drones | `Missions` is blank; provide objectives/rewards and draw/discard handling. Salvage is only a question in `Rules!A73`. Drones have final-phase actions but need placement, attackability, limits and resource-transfer details. |
| G-11 | Equipment and market completeness | No Scientific-category cards exist in the primary table; define category deck/copy counts and exhausted/stale market behaviour. EMP Missiles lacks device-health/VP values; an orphan SCI LVL1 requirement is unattached. Weaponized Cargo Hold says “+1 p per attack”: plasma resource or intended weapon effect? Resolve before implementation. Alternative cargo build recipes remain distinct build variants, but now share one approved repair recipe per name. |
| G-12 | Discoveries | Two sets have seven rows including duplicate sixth entries; decide identities/set size and bonuses beyond six. Define removed-card counts by player count, research-deck placement, empty piles and upgrade draw/discard order. Six copied formulas contain `#REF!`; source chart values are not game rules. |
| G-13 | Scoring, reputation and finish line | Choose end trigger, target duration, final VP/ownership treatment, winner/ties; define reputation amounts, unlocks/perks and faction behaviour. Resolve Syndicate versus Consortium naming. Destroyed equipment's VP treatment is not decided by moving it to a damaged pile. |
| G-14 | Armor Reinforcement remaining card fields | The requested effect and initial build/repair recipes are recorded in `equipment-additions.md`. Assign its physical footprint, own device-health capacity, VP, any prerequisite and deck copy count before producing a complete card. Its passive ship-wide interpretation and five-resource build are initial design choices to playtest, not source-workbook values. |
| G-15 | New device card fields and event completion | Five disabling devices and their shown costs/effects/limits are now approved provisionally. Assign own device health, footprint, VP, prerequisites, market category and deck quantity; resolve shield/non-player interactions and firing-order edge cases. Arrival d6 check, final Folder stop, rotation exemption, pre-check Scanner Disruption and Ion Storm are adopted. The expanded 73-card lineup and one-copy composition are approved provisionally. Define remaining storm eligibility/no-target handling, deck exhaustion/discard/reshuffle, future persistent effect timing and scope interactions; distinguish proposed common resolution conventions from adopted card effects. |

## Proposed content, not approved equipment

These suggestions remain outside the current equipment catalog and repair table:
Research Lab, Trade Interface, Decoy Emitter, Shield Generator, Repair Bay,
Energy Capacitor, Survey Array and Recycler. Their names describe possible gaps
in science, commerce, deception, defense, repair and storage; no recipe, cost,
footprint or final ability has been approved.

Suggested three-module role kits also remain proposals:

- All-purpose: Solar Array, Basic Cargo Hold, Light Laser.
- Science: Nuclear Engine, Solar Array, Basic Cargo Hold.
- Trader: Basic Cargo Hold, Budget Cargo Hold, Gas Analyzer.
- Mercenary: Light Missile, Armored Cargo Hold, Combat Reclamation Drone.
- Fighter: Light Laser, Light Missile, Armor Plating.

They are not balanced or assigned to hulls, and they do not replace the missing
baseline ship-card stats. The workbook's branch-wide activation brainstorm is
also unadopted; the current baseline remains up to three normal actions.

The five [disabling devices](disabling-equipment.md) and their
[table](disabling-equipment.csv) are now **approved provisional equipment**, not
proposals: Sabotage Drone, Disruption Scanner, Power Disruptor, Arc Cannon and
System Breacher. They are included in the current 42-device type/repair catalogs.

[Arrival events](events.md), four event scopes and the complete
[73-card deck](event-deck.md) are approved provisionally, one copy each. Ion Storm
now uses random type-specific selection with random any-type fallback, not owner
choice. Remaining common resolution conventions and interactions still need review. Overcharge was not accepted. Unstable Technology remains a
potential discovery idea only. Neither is a current equipment card or event.

## Playtest observations to revisit after the gaps are resolved

- Eight maintenance resources can pay for several current repairs (each costs
  one or two), competing with replenishment. Test recovery speed and whether
  cheap outer equipment protects expensive inner systems too efficiently.
- Scanners may heavily increase rare-resource acquisition depending on modifier
  rules. Do not assume wrapping, clipping or stacking order.
- Replicated thorium can replenish seven energy per unit under the selected
  table. Test its economy alongside fabrication cost; the once-per-turn limit
  and maintenance timing still apply.
- Final-phase drone income and repeatable all-weapons attacks may dominate an
  economy without balanced starting stats, travel costs and victory incentives.

These are design risks to test, not evidence that an implemented exploit exists.

## Resolved in the current baseline

- All 42 current devices have delegated initial assignments across 11 functional
  types, separate from their market categories. Only Armor Plating and Heavy
  Armor Plating are Armor; Armored Cargo Hold remains Cargo and Armor Reinforcement
  Support. Scanner Disruption Array is Electronic Warfare; no current device has
  the Targeting tag. Types alone add no abilities (2026-11-01).
- The attacker chooses exposed equipment instead of rolling a random damage
  location. If armor touches it, a die sends the hit to armor on 1–3 or the target
  on 4–6. Equipment destruction loses leftover damage; future attacks that turn
  may target newly exposed equipment. The defender chooses among touching armor,
  and later weapon attacks within the same action as well as later Attack actions
  can select newly exposed equipment (2026-11-01).
- Armor must share a hex edge with the target; corner contact does not count.
  Protected armor can intercept, but disabled armor cannot until reactivated.
  The defender selects among eligible armor modules, with one interception roll
  per hit regardless of how many eligible modules touch (2026-11-01).
- Armor Reinforcement adds one successful armor-interception face while functional:
  1–4 hits touching armor, 5–6 hits the selected equipment. Its initial build/repair
  recipes are recorded; unfinished card fields remain G-14 (2026-11-01).
- EMP's disabling effect bypasses armor interception. Enclosed targeting,
  kinetic-damage routing and shields remain separate open questions (2026-11-01).
- One Move is one adjacent path; Space Folder is two legal moves for one action,
  energy charged only for the first leg (2026-11-01).
- Destroyed equipment goes to its owner's damaged pile, not out of the game;
  no functionality until repaired and reinstalled in a valid space (2026-11-01).
- Maintenance is separate from the three normal actions; shared resource cap is
  eight, and repair payments may span turns (2026-11-01, provisional balance).
- Hybrid repairs: partially damaged installed devices use iron/titanium/thorium/XM
  for 1/2/3/6 health points, allocated up to device maxima; unused points are lost
  after repairs. Broken devices use their fixed recipes and rebuild at full
  health. Rebuild payments may carry over, health points may not (2026-11-01).
- Static repair table has all 36 original equipment names approved, plus the
  requested Armor Reinforcement and five approved disabling devices; total repair units
  are half the original build total rounded down overall (2026-11-01).

- Five disabling devices with their initial costs/effects/limits and the arrival
  event procedure plus Ion Storm are approved provisionally. Event scopes may be
  player, planet, ring or system. The subsequently expanded 73-card deck was
  approved provisionally, one copy each; shared edge-case conventions remain open
  (2026-11-01).

Further changes go in [the rules](rules.md), [repair table](equipment-repair-costs.csv)
and the short [decision log](README.md#decision-log), not only in this tracker.
