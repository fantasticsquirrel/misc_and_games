# Unstable Space rules

**Working rules, 2026-11-04.** This consolidates the original partial workbook and
the designer's accepted decisions. It is not yet a complete playable ruleset:
starting stats, combat timing, economy conversions and victory still have
blocking gaps. See [remaining gaps](gaps.md) before implementing or playtesting.
See the [record and update guide](README.md) for status labels and precedence.

## 1. Setup and ships

### Confirmed ship options

Match setup offers **identical starting ships** or **asymmetric starting ships**.
The initial five ship roles are:

| Role | Intended focus |
| --- | --- |
| Normal / all-purpose | Balanced |
| Science | Exploration and discovery |
| Trader | Commerce |
| Mercenary | Combat and deception |
| Fighter | Combat |

The five roles do not yet have approved stats, equipment loadouts or assignments
to physical hull templates. Suggested loadouts are not starting rules (G-01).

### Workbook setup baseline

Choose or randomly deal a ship card; set its energy to maximum. Each player rolls
a d20 three times, receiving the resource shown on each result:

| d20 | Resource |
| --- | --- |
| 1–6 | Hydrogen |
| 7–9 | Plasma |
| 10–14 | Iron |
| 15–17 | Titanium |
| 18–20 | Thorium |

Expose `player count + 1` equipment cards **of each category** in the shared
market. The workbook names Industrial, Combat, Scientific and Special, but the
populated catalog contains no Scientific equipment, so market/deck preparation
cannot yet be completed literally for all categories (G-11).

For discovery setup, the workbook removes an unspecified number of cards based
on player count, then deals exploration cards face down evenly across six
planet-type slots. That removal count and research-deck preparation are unresolved
(G-12). Player count, first player, starting locations, energy/cargo limits and
other ship stats are also unresolved (G-01).

Sources: `Rules!X2:AC10, X11:Y12, A128:A129`; `Equipment!J1:J4`.

## 2. Orbital board and movement

### Confirmed board behaviour

- The inner ring's four planets begin at 12, 3, 6 and 9 o'clock.
- The middle and outer rings each have eight planets, beginning at 12 o'clock
  and spaced every 45 degrees (12, 1:30, 3, 4:30, etc.).
- An orbital advance turns the **outer ring 18 degrees clockwise**. Coupled
  gearing determines the other rings' motion.
- Ships stay with the planet they occupy when the rings turn.
- Ships travel along the board's paths. Cross-ring paths must line up; a planet
  can therefore be unable to reach the next ring during some turns.
- **One Move action crosses one path to the next adjacent planet.**
- **Space Folder:** two consecutive legal moves for one action. Only the first
  leg consumes movement energy; the second is free. It does not create a route
  where paths fail to align. Its workbook restriction against actions/events at
  the intermediate stop is retained (`Equipment!F27`).

**Timing still needs precise wording:** the designer said the board advances at
the end of every “round/turn (after each player goes).” The working interpretation
is once after every player has taken a turn, not after each individual player.
This interpretation must be confirmed before it becomes an engine rule (G-02).

### Movement energy (workbook baseline, updated legality)

Costs apply in both directions when a legal path exists:

| Connection | Energy per ordinary move |
| --- | ---: |
| Inner to inner | 1 |
| Inner to middle | 2 |
| Middle to middle | 3 |
| Middle to outer, aligned | 4 |
| Outer to outer | 6 |

The workbook's five-energy **unaligned** middle/outer move is superseded: it is
not legal merely by paying more. Nuclear and Plasma Engines each reduce movement
cost by one in their equipment descriptions; stacking and the minimum cost still
need definition (G-03). They do not grant extra moves.

Sources: `Rules!A103:A110`; `Equipment!F22:F23, F27`.

### Physical model evidence, not extra rules

The uploaded gears yield **inner : middle : outer = 12 : −3 : 2**, assuming the
ordinary spur gears rotate on fixed base-mounted axes. Under that assumption,
an 18-degree clockwise outer advance gives 27 degrees counterclockwise middle
motion and 108 degrees clockwise inner motion. Tooth counts are inner 10,
middle 40 internal/40 external, outer 60 internal, with 15-tooth inner idlers and
10-tooth outer idlers. This is model-derived, conditional on the intended assembly;
the fixed-axis mounting and phase-compatible idler population need confirmation
(G-02). Illustration/tool settings are not independent rule authority.

The meshes provide Fighter A, Fighter B and Freighter A templates and three-/four-
hex module shapes. Template recess counts are not approved gameplay capacities
or role assignments. Sun access, route tolerances and placement restrictions
still need definition (G-01, G-02, G-04).

## 3. Turn sequence

1. **Opening maintenance.** Confirmed: maintenance is separate from the three
   normal actions. Spend at most **eight resource units total this turn**, shared
   between replenishment and equipment repair. See section 5.
2. **Trading-post interaction.** Workbook: buy/sell with a trading post once per
   turn. Whether this spends one of the three actions is unresolved (G-08).
3. **Missions.** Workbook: draw two, keep up to one; maximum four active missions.
   The mission catalog itself is missing (G-10).
4. **Up to three normal actions.** Repeat actions unless a specific limit applies:
   Mine, Harvest, Attack, Research, Explore, Move, or Buy/Build equipment.
   Buying/building is limited to once per turn.
5. **Final phase.** Each drone/automated facility may take one action. Equipment
   relocation follows the paid-swap rule below. Players at the same location may
   trade resources without a stated numerical limit. Reveal completed missions
   and receive their rewards. Equipment salvage is a question, not an action with
   defined effects (G-10).

Cargo may be jettisoned at any point during the owner's turn. Apply orbital
advance at the eventual confirmed timing, not a timing invented by this document.

Sources: `Rules!A46:A78`. The alternative “activate every piece on a branch” idea
in `Random Ideas!A1` has **not** replaced this three-action structure.

## 4. Equipment, cargo and exposure

### Assigned functional types

All 42 current devices have one assigned functional type and descriptive tags
in the [equipment type catalog](equipment-types.csv); see [type definitions](equipment-types.md).
These are separate from Industrial/Combat/Scientific/Special market categories.
Types and tags identify equipment; they do not grant new abilities.

Only **Armor Plating** and **Heavy Armor Plating** currently have the Armor type
and can intercept under the existing rules. Armored Cargo Hold is **Cargo**, not
Armor; high device health does not grant interception. Armor Reinforcement is
**Support**, while Scanner Disruption Array is **Electronic Warfare**, not Sensor.
No current device has the reserved **Targeting** tag. Weaponized Cargo Hold remains
Cargo while its attack-linked source effect is unresolved.

### Installation and normal operation

Workbook baseline:

- A player may have only one equipment of each name. Alternative build recipes
  for a cargo hold do not create a second equipment name.
- Buying/building requires the listed resources and an available permitted slot;
  spend the resources into the pool, place the equipment, and start it at full
  **device health**. Refill the vacated market position from the same category.
- Equipment needs at least **one device health** to function, unless disabled or
  another explicit effect prevents its operation. Branch capacities/category
  restrictions depended on ship cards in the workbook; their translation into
  the hex templates has not been chosen. Armor modules may be built anywhere under the
  original category rule, but still need a legal physical fit.
- Basic drill, harvester, starting cargo capacity and engine cannot be lost. The
  basic ship list also includes an energy bar and basic plasma gun; exact outputs
  and whether the gun shares the same protection need definition (G-01).
- Installed equipment is fixed unless moved by a defined rule. The final-phase
  relocation rule costs **one iron OR one titanium to swap two pieces**. No new
  free relocation of intact equipment was granted.

Sources: `Rules!A2:A16, A25:B39, A70:A72`.

### Device health: equipment durability, not protective armor

**Confirmed terminology:** the equipment-card stat and slots formerly called
“armor” are now **device health**. Protective equipment names such as Armor
Plating, Heavy Armor Plating and Armor Reinforcement remain unchanged. Those
modules also have their own device health, separate from their protective effect.

The workbook explicitly tracks equipment health in the associated **card's
slots**: `Rules!B15` says to fill the card's “armor slots” completely when built;
`A5` starts equipment at full health and `A6` requires at least one remaining
health to operate. The precise physical marker (cube, token or another method)
is not specified. No individual-hex health system is defined by the source.

Examples from `Equipment!G`: Light Laser has **2 device health** (G15), Armor
Plating **5** (G25), and Heavy Armor Plating **7** (G26). Damage affects the hit
equipment's device health, including the armor module when it intercepts a hit.
The card slots and maintenance rules strongly imply damage persists until
restored; the workbook does not explicitly spell out that persistence, and no
automatic health reset has been defined (G-06).

### Confirmed outside-in protection

A module is **exposed** when at least one of its external hex edges borders empty
space connected to the ship's exterior. A completely enclosed internal hole does
not expose it. Edges shared between cells of the same module are internal edges,
not exposed boundaries. Surrounding equipment can therefore shield an inner
module completely.

- Completely surrounded green 4-2 module: protected from outside-in damage.
- An outside module is hit but still occupies the surrounding space: the inner
  module remains protected while fully covered.
- If that surrounding module is removed, the new exterior-connected opening can
  expose the inner module.

Exposure establishes vulnerability; it does not itself deal damage. The attacker
chooses an exposed target under section 6; excess damage does not spill over.
Armor contact means sharing at least one hex edge, not merely a corner. Protected
armor may still intercept a hit under section 6; that is an explicit exception to
the ordinary exposed-target restriction. Remaining hull-boundary and timing
details are tracked in G-04/G-05.

### Destroyed equipment and cargo

**Confirmed:** destroyed equipment is removed from the ship and returned to its
owner's **damaged-equipment pile**, not removed from the game. It provides no
functionality until repaired and installed back on the ship. Its vacated space
can expose other equipment. After repair, it may be installed in **any valid
empty space that fits it**, not only its former position.

Each resource occupies one cargo space. **Confirmed discovery direction:** whether
a research or exploration discovery occupies cargo space depends on the individual
card and its specifics. Do not apply a blanket cargo requirement by discovery
type. This supersedes the workbook's blanket one-space rule for research discoveries.
The accepted second selection assigns cargo card by card; other card assignments
and cross-system interactions remain G-09/G-12.
Loss and replacement follow the card-specific framework below. The effect of
loss on already-earned rewards and ongoing effects still needs explicit card text;
no universal recovery system is established by this decision.

**Confirmed resource-cargo rule:** resources are kept in one shared ship cargo
pool, not assigned to individual cargo holds. When a cargo hold is destroyed,
remove its capacity and recalculate the ship's remaining cargo capacity. If the
resources no longer fit, the owner chooses which resources to lose until they fit.
Return those lost resources to the supply. There is no per-hold resource transfer
step and no recoverable wreckage from this loss under the current rule.

Example, with no discoveries or disabled holds involved: a ship has nine resource
units and loses a hold, leaving six cargo spaces. Its owner chooses three resource
units to return to the supply and keeps the other six. The destroyed hold itself
still goes to the damaged-equipment pile under the equipment rule above.

Still-installed disabled holds retain their physical storage capacity. Count
that surviving storage when checking overflow after another hold is destroyed;
disabling alone does not discard resources. A destroyed hold no longer contributes
storage or disabled cargo spaces. The spending restriction below applies to the
remaining disabled or locked spaces.

The resource-pool decision does not silently assign discovery-loss priority or
permit discarding discovery cards as though they were resources. Discovery
interactions remain unresolved (G-09).

### Incoming resources and cargo overflow

**Confirmed:** accept all incoming resources into the ship's shared resource
pool first. If that puts the ship over its maximum cargo capacity, the owner
then chooses resources to discard until the cargo fits at or below that capacity.
Return the discarded resources to the supply. The choice may include old or
newly received resources; it is not limited to rejecting the incoming units.
This does not require a separate unload action.

Example, with resources only: a ship holding ten resources in ten cargo spaces
receives three more. Add all three, then choose any three resources from the
combined thirteen to return to the supply. The ship finishes with ten.

Sources: accepted 2026-11-01 equipment, 2026-11-02 cargo and
2026-11-03 card-specific discovery decisions;
`Rules!A19:A22, A28:A29, A41`.

### Disabled is different from destroyed

**Disabled** (also called **deactivated**) equipment remains installed until
destroyed or otherwise legally removed. It can still take device-health damage
under normal targeting/exposure rules, and its occupied hexes still physically
protect equipment it surrounds. Disabling does not open a hole or make the device
invulnerable. At zero device health, remove it to the owner's damaged pile as usual.
Its abilities remain off: in particular, disabled armor still provides physical
cover but **cannot intercept** until reactivated. Physical enclosure is distinct
from an active armor-interception ability.

Place a disabled token on disabled equipment. A disabled cargo hold retains its
physical storage, but imposes a **minimum resource balance** instead of locking
particular resource tokens:

- Add up the ship's disabled or locked cargo spaces. That total is the minimum
  number of resource units that spending must leave aboard.
- The maximum number of resource units currently spendable is
  `max(0, current resource units - disabled or locked cargo spaces)`.
- The owner may choose any resource types from the shared pool to pay a cost,
  provided that payment does not take the total below the minimum balance.
  Resources are never tagged, assigned to a hold or individually marked locked.
- Gaining resources increases the amount that can be spent; those spendable
  units can be chosen from any resources aboard, not only the newly gained ones.
- Reactivating a hold removes its disabled spaces from the minimum balance.
  If the current resource total is already below that balance, none can be spent;
  the rule does not create extra resources to fill the shortfall.

**Example:** a ship has ten total cargo spaces, four disabled, and eight resource
units. It may spend four units of any available types, leaving four. If it then
gains two units, it has six and may spend any two of those six, not just the new
arrivals. Reactivating the four-space hold removes that four-resource floor.

**Confirmed use-versus-loss distinction:** voluntary resource use must respect
the minimum balance, including building, repairs, selling and giving resources
away. Being disabled prevents use; it does not protect resources from loss.
Forced losses from events, theft or destroyed cargo capacity can take the resource
total below the floor. Apply the required loss normally, including the approved
owner-choice overflow rule when a hold is destroyed. If the total is at or below
the floor, nothing can be spent until resources rise above it or reactivation
lowers the floor enough to permit spending.

Example: with four resources and four disabled cargo spaces, an event requiring
two resources to be lost leaves two resources aboard. Neither can be spent while
the four-resource floor remains.

Incoming-resource overflow uses the accept-then-discard procedure above, including
when the cargo pool was already full. Optional jettisoning outside that required
overflow procedure, transaction timing for resource swaps, and discovery-card
interactions still need precise rules (G-09). Do not infer those separate rules
from the approved spending and capacity-enforcement procedures.

**Confirmed:** reactivate during **opening maintenance**. Pay energy equal to
the total number of resource units in that device's fixed broken-device repair
recipe. For example, a recipe of one iron plus one hydrogen means **two energy**
to reactivate. Resource identities and trade values do not matter, and the repair
materials themselves are **not** spent. The [repair table](equipment-repair-costs.csv)
records `reactivation_energy` for all 42 devices; current costs are one or two.

Reactivation removes the disabled state and restores functionality, **not device
health**. It does not rebuild a destroyed device. There is no automatic expiry
and no additional normal action: opening maintenance remains separate from the
three actions. The existing eight-resource allowance counts materials spent on
maintenance, not stored energy consumed by reactivation; this is an application
of the material-unit definition, not a newly approved numeric limit. No separate
reactivation-count cap has been adopted.

Source: `Rules!A42:A45` for disabled tokens/cargo; accepted 2026-11-01 decisions
supersede the workbook's flat three-energy cost and unspecified phase. The
2026-11-02 minimum-balance decision replaces per-hold inaccessible-resource
tracking; no separate functioning-capacity accessibility calculation is used.

## 5. Maintenance and static repairs

**Confirmed current baseline:** opening maintenance does not spend any of the
three normal actions. Its allowance is **eight resource units per turn total**,
not eight actions or eight device-health/energy points. Energy/defense replenishment,
installed-device repairs and broken-device rebuilds share that allowance. Eight
is provisional for balancing.

### Partial damage: restore installed device health

For an installed device that still has at least one device health, spend any of
these resources during maintenance to restore health:

| One resource spent | Device-health points restored |
| --- | ---: |
| Iron | 1 |
| Titanium | 2 |
| Thorium | 3 |
| Exotic matter (XM) | 6 |

These are the confirmed current rates. You may allocate the resulting points
across partially damaged installed devices, up to each device's maximum health.
After all repairs, **unused device-health points are lost**; they cannot be saved
for another turn. A resource unit spent counts once against the shared eight-unit
allowance, regardless of how many health points it restores.

Example: one titanium can restore one health to each of two damaged installed
devices. If only one health is missing across all devices being repaired, the
other point is lost. Repairing device health does not remove a disabled token or
replace the separate reactivation rule.

### Broken equipment: fixed-recipe rebuild to full health

Equipment removed to the damaged pile cannot be restored with the partial-health
points above. Rebuilding it requires its fixed repair recipe:

1. Look up the fixed ingredients in [equipment-repair-costs.csv](equipment-repair-costs.csv).
2. Spend those ingredients during maintenance, counting each unit against the
   shared allowance. Payments may be spread over multiple turns; retain the
   per-equipment payment progress.
3. Once the full recipe is paid, the rebuilt equipment returns to **full device
   health**. It remains inactive until fully repaired **and** reinstalled in any
   valid fitting space during maintenance.

Rebuild payment progress may carry between turns; **unused health points may
not**. These are different forms of bookkeeping. Cancellation/refunds of partial
rebuild payments and handling fully repaired equipment without a fitting space
remain unresolved (G-06).

### Designing new repair recipes

The recipe's **total units** must be `floor(total original build units / 2)`.
Halving individual ingredient counts is a starting guideline for selecting
ingredients, not a runtime calculation. Fill out the target total with a fixed
recipe and obtain designer approval. Players do not choose replacement ingredients
when repairing. Alternative builds of the same equipment use the same repair row.

Examples: Light Laser costs one hydrogen + one plasma + one iron to build, so its
repair total is one resource, fixed as **one plasma**. A five-resource build has a
two-resource repair. The rejected independent-round-down method would have made
Light Laser free; it is no longer the rule.

The current 42-equipment table has 14 one-resource repairs and 28 two-resource
repairs. Budget Cargo Hold always repairs for one iron, even when constructed
using its hydrogen/titanium alternative. That fixed exception was part of the
approved table. The current recipes contain no exotic matter; that is not a ban
on exotic matter in future repair recipes.

The original 36 recipes were approved as a provisional baseline. The subsequently
requested **Armor Reinforcement** adds a five-resource build and two-resource
repair; see [new equipment](equipment-additions.md). Its costs are a delegated
initial balance choice, recorded separately from the workbook's catalog. The five
subsequently approved [disabling devices](disabling-equipment.md) add five more
fixed recipes. Their initial effects, costs and limits are the current provisional
baseline; unfinished card fields remain tracked separately.

### Energy replenishment

**Confirmed:** use the Rules-tab energy rates below. This is the single current
energy-replenishment table, not a selectable rules variant. Each resource unit
spent during opening maintenance restores:

| Resource spent | Energy restored per resource unit |
| --- | ---: |
| Hydrogen | 2 |
| Plasma | 4 |
| Thorium | 7 |
| Exotic matter | 10 |

Materials spent on energy replenishment count toward the shared eight-resource
maintenance allowance. This decision changes neither the separately approved
partial device-health repair rates (iron/titanium/thorium/XM: **1/2/3/6**) nor
reactivation's energy cost.

### Defense replenishment: unresolved symbol

`Rules!B53:F55` restores the undefined defensive glyph `f` at hydrogen 1, plasma 2
and exotic matter 5. Its meaning and restoration still need confirmation (G-07).
Selecting energy rates does not resolve this separate defensive mechanism.

Sources: `Rules!B56:F59` for the selected energy rates; `Resources!D4:D8` for
partial device-health restoration; accepted maintenance and energy decisions.
Original workbook imports are historical evidence; these maintained rules are
authoritative where later decisions supersede them.

## 6. Actions and energy

### Mine and harvest (workbook baseline)

**Confirmed direction (2026-11-04):** retain d20-based resource gathering; do
not replace it with planetary gas-resource decks. Use the existing **Gas Analyzer**
for the atmospheric-sensor role rather than add a duplicate device.

**Approved Gas Analyzer selection ability (working balance):** once per Harvest
action, with an installed, functioning Gas Analyzer, spend **1 energy** to roll
three possible d20 resource results and choose one. This three-die selection
replaces one normal resource-result roll, not the entire set of rolls granted by
other equipment. Resolve only the chosen result against the relevant planet's
resource table. It does not grant an extra Harvest action or three resource
rewards. Existing equipment bonuses are not deleted or silently stacked with this
ability: the order of modifiers, interactions with extra rolls and stacking still
need definition in G-08. Gas Analyzer build/repair costs remain unchanged.

Mining rolls a number of d20s determined by equipment to obtain resource types
from the planet's table. The Actions tab requires shipboard mining equipment and
a rocky planet or asteroid. Harvesting says to roll a d20 but has incomplete
requirements. Equipment adds rolls/modifiers and drones can act in the final
phase. Resource quantity per roll and the role of the planet's stock dice are not
defined; do not multiply those dice into income without a decision (G-08).

Source: `Actions!A2:C3`; `Sheet1!A3:J10`; equipment effects.

### Attack: target choice, armor interception and excess damage

**Confirmed target-resolution rules (2026-11-01):**

1. The attacker chooses which **exposed equipment** to hit. This replaces the
   workbook's random d6 damage-location rule.
2. If any functional armor module **shares at least one hex edge** with the chosen
   equipment, roll a die after declaring the attack and target: **1, 2 or 3 hits
   the armor instead; 4, 5 or 6 hits the chosen equipment**. Corner-only contact
   does not count. If several eligible armor modules touch it, the **defender
   chooses which takes an intercepted hit**. There is **one interception roll per
   hit**, not one roll per armor module and not extra chances for extra armor.
   Armor may intercept even when protected inside the ship and not itself
   exposed; this is an explicit exception to normal exposed-target selection.
   **Disabled armor cannot intercept until reactivated.**
3. If the weapon destroys equipment, any leftover damage is lost for that attack.
   It does not spill over into another module.
4. Future attacks on the same turn can target equipment newly exposed by the
   destroyed module's removal. This includes later weapon attacks within the
   **same Attack action** and attacks in **later Attack actions** that turn.

Equipment can modify armor-interception chances. The new **Armor Reinforcement**
is a passive support system while installed and functional: it adds one successful
armor-interception face, changing the result to **1–4 armor / 5–6 chosen equipment**
(four chances out of six). It does not add +1 to the rolled number, which would
make armor less likely to intercept under this low-number success convention.
It applies ship-wide where eligible armor already shares an edge with the target, costs no
additional activation energy, and does not itself count as an armor module.
The existing one-equipment-per-name rule prevents duplicate copies.

**EMP's disabling effect bypasses armor interception.** Resolve that effect
separately from EMP Missiles' kinetic damage; bypassing interception for the
disabling effect does not automatically bypass armor for the damage component.
Whether EMP may select completely enclosed equipment, how its kinetic damage is
routed, and how shields interact with its effects remain unresolved.

How future different modifiers combine, their bounds, and interception rules for
other unspecified disabling effects remain unresolved. The five approved
[disabling devices](disabling-equipment.md) have their own explicit interception
rules. Do not extend EMP's exception to other effects or add interception rolls/
stacking rules (G-05).

**Retained workbook baseline:**

One Attack action uses all weapons in the attacker's chosen order. The opponent
may return fire after damage is dealt. Shields take damage before other equipment
regardless of installation position. Extra damage from the weapon that depletes
a shield is discarded, but remaining weapons may still fire.

Using the new terminology, the workbook damage table gives laser 1 device-health
damage / 2 `f`, missile 2 device-health damage / 1 `f`, and plasma 2 device-health
damage / 2 `f` for a unit of each attack symbol. The meaning of
`f` and whether these values are per shot or per damage unit need confirmation.
The old `Rules!A41` d6 location roll is superseded by the confirmed target-choice
and armor-interception rule above. Range, remaining weapon timing, retaliation
details, player defeat and faction combat are not fully supplied (G-05).

Sources: `Rules!A32, A41, A92:A98`.

### Research and explore (workbook baseline)

A normal Research action draws one research discovery and keeps one; Explore
draws one exploration discovery and keeps one. Research uses decks corresponding
to planet types. Sets may span multiple planet types, but **Research and Exploration sets stay separate** (confirmed). Only completed Research cards count toward Research sets, and only completed Exploration cards count toward Exploration sets. This supersedes the workbook's mixed-type set rule.
Cards may have immediate or lasting effects. Workbook set bonuses below are added to card
VP, not replacements for the printed values:

| Cards in set | 1 | 2 | 3 | 4 | 5 | 6 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Bonus VP | 0 | 1 | 2 | 4 | 7 | 11 |

Two source sets have duplicate sixth cards and seven rows, but the bonus table
ends at six. Deck counts, identities and removed-card handling remain G-12.

Source: `Rules!A116:A132`; `Discovery Decks!A2:F27`.

### Card-specific discovery framework

**Confirmed working framework:** discoveries need not all be delivery tasks.
Cards can call for surveying, analysis, experiments, field research, recovering
and keeping a find, or turning it in. These are design options, not newly fixed
action costs, locations or requirements for every card.

Each card must state its objective, cargo requirement, reward and physical-sample
replacement rule. Some physical samples can be replaced through a stated method.
Other finds are one-time opportunities: losing the required irreplaceable sample
before earning its reward means discarding that discovery card with no points.
Such higher-risk opportunities should offer higher rewards than otherwise
comparable replaceable ones; numeric balance is not yet established.

A card must distinguish an incomplete objective, any physical sample carried,
and an earned reward.

**Completed discoveries (confirmed 2026-11-04):** move a completed discovery card
into the player's completed collection. It occupies no cargo space and retains
its earned points and credit toward sets. Later cargo damage or loss does not
remove that recorded achievement, its points or its set credit. After completion,
the player **may discard** any associated samples; discarding them is optional,
not mandatory, and does not forfeit the completed discovery's points or set credit.
Whether a voluntarily retained physical sample still occupies cargo and has any
further use remains unresolved; the completed card itself is cargo-free. Ongoing
card effects require their own rules. No universal sample recovery, automatic
replacement, or delivery destination is established.

The earlier ten-card starter selection is a proposal for review, not an approved
deck, except for the approved sensor additions below. The separate
[20-card second selection](discovery-cards.md) is now an **accepted working
baseline** with its listed objectives, cargo, costs, rewards and batch-specific
sample conventions. Its values remain provisional for playtesting, and it does
not finalize the earlier ten or establish universal sample-replacement rules.
How these objectives fit the inherited Research/Explore draw actions, which
same-type set each card belongs to, and printed/set-bonus scoring timing remain
to be resolved (G-12).

**Approved sensor additions to four starter designs (working balance):**

- Magnetic Echo Survey requires functioning **Mining sensors** at each survey;
  its proposed reward increases from 2 to **3 VP**.
- Atmospheric Comparison requires a functioning **Gas Analyzer** at each
  atmosphere analysis; its proposed reward increases from 3 to **4 VP**.
- Crystal Resonance Test requires functioning **Geologic Scanners** for final
  analysis; its proposed reward increases from 2 to **3 VP**.
- Radiation Exposure Trial requires a functioning **Universal Scanner** for
  final testing; its proposed reward increases from 4 to **5 VP**.

These gates apply when performing the named step, not merely to draw or carry
its card. A disabled required sensor prevents the step but does not erase prior
progress. Approval of these additions does not finalize other starter-card costs,
locations, objective timing or scoring integration, or approve the other six
starter cards. All remain subject to playtesting.

### Other explicit energy costs

These workbook effects are separate from movement and resource construction costs:

| Equipment / effect | Energy | Timing or limitation stated in source |
| --- | ---: | --- |
| Reactivate disabled equipment | Fixed repair recipe resource-unit total (currently 1 or 2) | Opening maintenance; restores function, not health |
| Plasma Modification Array | 5 | Attack's weapons deal plasma damage |
| Energetic Ordnance | 3 | +1 per kinetic weapon for that attack |
| High Intensity Lasers | 3 | +1 per energy weapon for that attack |
| Combat Reclamation Drone | 1 | After an attack, resource-roll effect |
| Scanner Disruption Array | 7 | After moving; avoids events/immunity for rest of own turn; attacking cancels it |
| Resource Replicator | 3 | Once per turn, duplicate a non-exotic resource in cargo |

Weapon boosts are paid for the attack, not separately for every weapon. Ordinary
firing, mining, harvesting, research, exploration and building have no universal
energy surcharge specified; that absence is not a confirmed rule that all such
actions must remain free. Scrap Cannon consumes resources under its own effect.

Sources: `Rules!A44`; `Equipment!F18:F21, F29, F31, F44`.

The five new disabling devices have separate approved activation costs: Sabotage
Drone 2 energy, Disruption Scanner 1, Power Disruptor 2, Arc Cannon 2 and System
Breacher 2. Each is usable at most once during its owner's turn within an otherwise
legal Attack action, not an extra action. These limits do not silently change EMP
Missiles; see [the complete effects and limits](disabling-equipment.md).

### Arrival events

**Confirmed procedure:** after arriving at a planet, allow Scanner Disruption
Array activation before the event check. If not avoiding the event, roll a d6:
**1 draws and resolves an event card**; 2–6 does not. Space Folder checks only at
its final stop. Orbital rotation carrying a ship with its planet does not cause
an arrival check.

**Ion Storm:** one card per primary equipment type. Randomly choose a functioning
device of that type on the arriving ship and disable it. If none of that type
is eligible, randomly choose a functioning device of any type instead. There
is no player choice. This is an event, not device-health damage; no-target and
basic-system/exposure edge cases remain open.

Events can have **player**, **planet**, **ring** or **system** scope. A planet event
is tied to the planet occupied by the player who drew it; cards must say what
within that scope is affected. The scope labels do not give every card the same
effect or duration. See [events](events.md) for current rules and open edge cases.
The [73-card event deck](event-deck.md) and [card table](event-deck.csv) are the
approved provisional baseline, **one copy per unique card**. The original generic
Ion Storm and suggested two-copy candidate deck are superseded. Shared edge-case
conventions remain labelled separately from approved card effects.

Original event hooks were discovery effects (`Rules!A132`), Scanner Disruption
Array (`Equipment!F29`) and Space Folder (`Equipment!F27`), not a complete deck.
The accepted arrival procedure is a later design decision, not a recovered
workbook rule.

## 7. Economy, reputation and ending the game

Resources are hydrogen, plasma, iron, titanium, thorium and exotic matter, plus
an unresolved gold/money relationship. `Resources!B2:B8` lists base values
1, 3, 2, 4, 6, 10 (gold), 15 respectively; these are not a complete buy/sell price
schedule. Co-located player resource trading is unrestricted in count during the
final phase. Starting funds, trade-post locations/spreads and resource supply
remain G-08.

Workbook reputation baseline:

- Pirate and Syndicate reputation cannot fall below zero. Increasing one reduces
  the other by the corresponding amount, to that floor.
- Pirate reputation comes from attacking players/Syndicate and pirate missions.
- Syndicate reputation comes from attacking pirates, research, exploration and
  Syndicate missions.
- Defending does not change either reputation.
- Reputation is intended to unlock equipment, perks and VP, but amounts,
  thresholds and exact perks are not yet defined.

The workbook names equipment VP, reputation, faction kills and discoveries as
scoring sources. **There is no confirmed victory condition, end trigger, final
scoring timing or tie-breaker.** Resolve G-01/G-13 before calling this a complete
game. “Consortium” in a model filename is not confirmation of a third faction or
a rename of Syndicate.

Sources: `Rules!A74, A85:A89, A146:A162`; `Resources!A2:B8`.

