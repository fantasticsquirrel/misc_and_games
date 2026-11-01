# Unstable Space remaining gaps

Updated **2026-11-01**. All entries below are **open** unless stated otherwise.
These are questions, not implicit rules. Keep stable IDs when updating them;
close resolved items with a short decision/date and link to the current rule.

## Resolve before a complete playable ruleset

| ID | Gap / decision needed | Evidence and why it matters |
| --- | --- | --- |
| G-01 | Player count, starting player/locations, ship stats and victory scope | `Basic Ship Card` is empty. Define maximum energy, basic tool output, cargo, armor, footprint capacity and how the five roles use the physical hulls. Confirm the basic gun's permanent/non-permanent status. Identical/asymmetric mode and role focuses are approved, not loadouts. |
| G-02 | Exact orbital trigger and geometry | Is the 18-degree clockwise outer advance once after all players act? That is the current interpretation, not a separate confirmation. Confirm fixed-axis gear assembly/idler population, exact connection tolerance, cross-ring path tests, sun access and route blockers. Mesh-derived ratio is conditional. |
| G-03 | Movement modifiers and minimum cost | Each of two differently named engines reduces energy by one. Decide stacking/minimum without allowing accidental negative-cost moves. Space Folder's second leg is free, but edge cases at intermediate locations and forced events need precise timing. |
| G-04 | Hex installation/exposure details | Confirm hull-boundary handling, corner-only gaps versus shared-edge connectivity, whether empty module pockets may be filled, allowed initial placement/category restrictions, fit after swaps and what happens if an installed piece is disabled but still blocks an edge. Define whether armor “touching” the target means a shared edge or also a corner. Complete enclosure and exterior-connected exposure are already decided. |
| G-05 | Remaining combat timing and defeat | Attacker choice of exposed equipment, base armor interception on 1–3 versus target on 4–6, defender choice among touching armor, loss of excess damage and new targets within the same/later Attack actions are decided. Determine whether an intercepting armor module must itself be exposed or functional; define how future different interception modifiers combine and their bounds. Armor Reinforcement alone uses 1–4 armor / 5–6 target. Do not invent multiple interception rolls. Define range, directional effects, retaliation, shield timing, faction ships and player elimination/recovery. |
| G-06 | Repair completion and disabled-equipment timing | Decide armor on completed rebuild, restoration of partially damaged installed armor, cancellation/refund of partial payments, and handling fully paid equipment without a fitting space. Assign the existing three-energy disabled reactivation to a phase; destroyed and disabled are distinct. Decide how ownership/one-per-name applies to damaged inventory and replacement purchases. |
| G-07 | Replenishment conversion table and defensive symbol | `Rules!B49:F59` and `Resources!C2:D8` conflict. Pick rates; define `f` instead of assuming shields. The eight-resource cap and static destroyed-equipment recipes are already accepted. |
| G-08 | Resource acquisition and trading economy | Define resources per d20 result, planet dice/stock/depletion, legal mining/harvesting sites, roll modifier bounds and timing. Define gold versus money, starting funds, trade prices/spreads/locations and whether the trading-post action consumes one of the three actions. |
| G-09 | Cargo rules | Define loss choice/transfer order on cargo destruction, over-capacity gains, cargo location bookkeeping, exploration-discovery cargo requirements and whether spent repair materials occupy cargo while work is incomplete. Disabled hold cargo remains inaccessible, not destroyed. |
| G-10 | Missions, salvage and drones | `Missions` is blank; provide objectives/rewards and draw/discard handling. Salvage is only a question in `Rules!A73`. Drones have final-phase actions but need placement, attackability, limits and resource-transfer details. |
| G-11 | Equipment and market completeness | No Scientific-category cards exist in the primary table; define category deck/copy counts and exhausted/stale market behaviour. EMP Missiles lacks armor/VP; an orphan SCI LVL1 requirement is unattached. Weaponized Cargo Hold says “+1 p per attack”: plasma resource or intended weapon effect? Resolve before implementation. Alternative cargo build recipes remain distinct build variants, but now share one approved repair recipe per name. |
| G-12 | Discoveries | Two sets have seven rows including duplicate sixth entries; decide identities/set size and bonuses beyond six. Define removed-card counts by player count, research-deck placement, empty piles and upgrade draw/discard order. Six copied formulas contain `#REF!`; source chart values are not game rules. |
| G-13 | Scoring, reputation and finish line | Choose end trigger, target duration, final VP/ownership treatment, winner/ties; define reputation amounts, unlocks/perks and faction behaviour. Resolve Syndicate versus Consortium naming. Destroyed equipment's VP treatment is not decided by moving it to a damaged pile. |
| G-14 | Armor Reinforcement remaining card fields | The requested effect and initial build/repair recipes are recorded in `equipment-additions.md`. Assign its physical footprint, own armor capacity, VP, any prerequisite and deck copy count before producing a complete card. Its passive ship-wide interpretation and five-resource build are initial design choices to playtest, not source-workbook values. |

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

## Playtest observations to revisit after the gaps are resolved

- Eight maintenance resources can pay for several current repairs (each costs
  one or two), competing with replenishment. Test recovery speed and whether
  cheap outer equipment protects expensive inner systems too efficiently.
- Scanners may heavily increase rare-resource acquisition depending on modifier
  rules. Do not assume wrapping, clipping or stacking order.
- Replicated thorium's net energy value depends on the unresolved recharge
  table; the once-per-turn limit and maintenance timing still apply.
- Final-phase drone income and repeatable all-weapons attacks may dominate an
  economy without balanced starting stats, travel costs and victory incentives.

These are design risks to test, not evidence that an implemented exploit exists.

## Resolved in the current baseline

- The attacker chooses exposed equipment instead of rolling a random damage
  location. If armor touches it, a die sends the hit to armor on 1–3 or the target
  on 4–6. Equipment destruction loses leftover damage; future attacks that turn
  may target newly exposed equipment. The defender chooses among touching armor,
  and later weapon attacks within the same action as well as later Attack actions
  can select newly exposed equipment (2026-11-01).
- Armor Reinforcement adds one successful armor-interception face while functional:
  1–4 hits touching armor, 5–6 hits the selected equipment. Its initial build/repair
  recipes are recorded; unfinished card fields remain G-14 (2026-11-01).
- One Move is one adjacent path; Space Folder is two legal moves for one action,
  energy charged only for the first leg (2026-11-01).
- Destroyed equipment goes to its owner's damaged pile, not out of the game;
  no functionality until repaired and reinstalled in a valid space (2026-11-01).
- Maintenance is separate from the three normal actions; shared resource cap is
  eight, and repair payments may span turns (2026-11-01, provisional balance).
- Static repair table has all 36 original equipment names approved, plus the
  requested Armor Reinforcement's delegated initial recipe; total repair units
  are half the original build total rounded down overall (2026-11-01).

Further changes go in [the rules](rules.md), [repair table](equipment-repair-costs.csv)
and the short [decision log](README.md#decision-log), not only in this tracker.
