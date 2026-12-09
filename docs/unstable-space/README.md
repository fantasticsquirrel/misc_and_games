# Unstable Space design record

This folder is the maintained rules reference for Unstable Space, an unfinished
board-game design. It is not an implemented game or a release announcement.
Current baseline: **2026-11-04**.

- [Rules](rules.md): confirmed decisions incorporated into the original workbook
  rules, with inherited or unresolved material labelled.
- [Equipment repair costs](equipment-repair-costs.csv): 42 current fixed recipes,
  including build costs, reactivation energy and original-versus-new-design provenance.
- [New equipment](equipment-additions.md): requested additions beyond the workbook.
- [Assigned equipment types](equipment-types.md) and [type catalog](equipment-types.csv):
  the 42 current devices, with functional types separate from market categories.
- [Disabling devices](disabling-equipment.md) and [device table](disabling-equipment.csv):
  five approved provisional additions, included in the current type/repair catalogs.
- [Events](events.md): approved arrival check and four effect scopes;
  [the 73-card deck](event-deck.md) and [card table](event-deck.csv) are approved
  provisionally, one copy each. Remaining interaction conventions stay labelled.
- [Discovery cards](discovery-cards.md): the accepted second working selection of
  20 cards, with batch-specific sample conventions and provisional balance values.
- [Remaining gaps](gaps.md): decisions still needed, in roughly playable-first order.

## Reading the status labels

**Confirmed** means the designer explicitly chose it in the design discussion.
**Workbook baseline** means it comes from `Game Mechanics.xlsx` and has not been
superseded; it is not a claim that the partial design has been playtested.
**Interpretation / unresolved** is not a rule to silently implement.
Specific equipment effects may override general rules where explicitly stated.

The approved repair table and eight-resource maintenance allowance are the
current **provisional balance baseline**: use them consistently until a later
decision changes them. Provisional does not mean optional during a match.

## Keep updates light

1. Put an accepted decision directly into the relevant section of `rules.md` or
   the repair CSV. Keep one current rule, not competing paragraphs.
2. Record the date, short reason and any superseded rule in the decision log
   below. Update affected examples and links at the same time.
3. Close or amend its stable `G-xx` entry in `gaps.md`. New suggestions remain
   proposals there until the designer accepts them; do not promote a tool's
   behaviour, an inference, or a spreadsheet brainstorm into a rule.
4. For repair changes, keep one row per equipment name. Check that the repair
   quantities sum to `floor(build_resource_total / 2)`, including every alternative
   build recipe. Resource identity is fixed by the table, not chosen during play.
   Keep `reactivation_energy` equal to `repair_resource_total`; reactivation spends
   energy, not those materials.
5. Keep source cell references when copying workbook material. If two source
   entries disagree, preserve the disagreement in the gap list until resolved.
   Once resolved, keep only the chosen current values; record the decision without
   repeating rejected numeric alternatives in maintained tables.
6. Use **disabled** consistently in current text; **deactivated** is a synonym.
   Distinguish physical occupied-hex protection from active armor interception.
7. Review a documentation-only diff before committing. Do not change game code,
   original uploads, unrelated game rules, or release artifacts as a side effect.

## Decision log

| Date | Decision | Supersedes / qualification |
| --- | --- | --- |
| 2026-10-31 | Inner planets start at 12/3/6/9; both outer rings have eight positions beginning at 12 o'clock, spaced 45 degrees. Outer rotation step is 18 degrees clockwise. | Full-round versus individual-turn trigger still needs explicit wording; see G-02. |
| 2026-10-31 | Ships move with their planet; travel uses printed paths and cross-ring paths must line up. | Removes the workbook's unaligned middle/outer travel option. |
| 2026-11-01 | One Move action crosses one path to an adjacent planet. Space Folder gives two consecutive legal moves for one action, energy only on the first leg. | Engines' minimum-cost and stacking details remain open. |
| 2026-11-01 | Match setup offers identical or asymmetric ships; five roles are all-purpose, science, trader, mercenary and fighter. | Loadouts and stats remain proposals. |
| 2026-11-01 | Outside-in exposure is through empty space connected to the ship exterior; enclosed holes do not expose equipment. | Refines workbook branch-based protection into hex-layout protection. |
| 2026-11-01 | Destroyed equipment returns to its owner's damaged pile, inactive until repaired and installed in any valid space. | It is not removed from the game. Free rearrangement of other equipment was not granted. |
| 2026-11-01 | Opening maintenance is separate from the three normal actions; repairs and replenishment share eight resource units per turn; repair progress may span turns. | Replaces the workbook limit of five. Eight is a provisional balance value. |
| 2026-11-01 | Static repair recipes total half the original build-resource count, rounded down overall. Light Laser costs one plasma. All 36 listed recipes approved as the current baseline. | Supersedes independently rounding every ingredient down during play. Per-ingredient halving is only a recipe-design guideline. |
| 2026-11-01 | Attacker chooses exposed equipment. If armor touches it, roll after declaration: 1–3 hits armor, 4–6 hits the target. Destroying equipment loses leftover damage; future attacks that turn may target newly exposed equipment. | Supersedes the random d6 damage-location roll. Multiple-armor selection, weapon/action granularity, touching geometry and armor eligibility were subsequently resolved below. |
| 2026-11-01 | Defender chooses which touching armor takes an intercepted hit. Later weapons within the same Attack action and attacks in later Attack actions can target newly exposed equipment. | Resolves armor selection and weapon/action granularity from the preceding entry; contact and eligibility were subsequently clarified below. |
| 2026-11-01 | Add Armor Reinforcement and permit equipment to modify interception. Initial passive effect is +1 successful armor face: 1–4 armor / 5–6 target. Build: two iron, two titanium, one plasma; repair: one iron, one titanium. | Designer requested the module and delegated cost selection. Costs and ship-wide passive interpretation are initial balance choices; footprint, own device health, VP and prerequisites remain G-14. |
| 2026-11-01 | Armor contact requires a shared hex edge, not a corner. Protected armor may intercept; disabled armor cannot until reactivated. Defender chooses among eligible armor, with one interception roll per hit regardless of the number touching. | Protected armor interception is an explicit exception to normal exposed-target selection. Does not decide EMP/disable interactions or future modifier stacking. |
| 2026-11-01 | Rename equipment durability and its card slots to **device health** everywhere in the current rules. | Protective Armor Plating, Heavy Armor Plating and Armor Reinforcement names/effects are unchanged. Original source quotations retain historical terminology only with this mapping. |
| 2026-11-01 | Use hybrid repairs: installed partial damage restores 1/2/3/6 device health per iron/titanium/thorium/XM; broken equipment uses its fixed recipe and returns at full health. Unused health points after all repairs are lost. | Selects the Resources-tab health rates; supersedes the Rules-tab health rates and the reconsidered fixed-price-for-all proposal. Rebuild payment progress still carries over; health points do not. Shared eight-resource allowance remains. |
| 2026-11-01 | EMP's disabling effect bypasses armor interception. | Does not decide targeting completely enclosed equipment, EMP Missiles' separate kinetic-damage routing, shields or other disabling effects. Later entries record the subsequently approved disabling devices. |
| 2026-11-01 | Assign 11 functional types across the original 37 current devices under delegated design authority. Only Armor Plating and Heavy Armor Plating are Armor; Armored Cargo is Cargo, Armor Reinforcement is Support, Scanner Disruption Array is Electronic Warfare. | Initial classifications do not change abilities, market category or costs. No current device has Targeting. |
| 2026-11-01 | Develop Sabotage Drone, Disruption Scanner and Ion Storm concepts. | Concept-stage record; detailed device and event rules were subsequently adopted in the next entries. |
| 2026-11-01 | Adopt Sabotage Drone, Disruption Scanner, Power Disruptor, Arc Cannon and System Breacher with the shown initial costs, effects and limits. | Provisional balance baseline; current equipment/type/repair catalogs now contain 42 names. Own device health, footprints, VP, prerequisites and market/deck fields remain incomplete. |
| 2026-11-01 | Adopt the d6 arrival event check (1 draws a card), final Space Folder stop only, no orbital-rotation check, and Scanner Disruption Array activation before checking. Ion Storm disables one functioning device chosen by the arriving owner. | Historical initial Ion Storm selection was later superseded by random type-specific variants below; deck administration and interactions remain tracked separately. |
| 2026-11-01 | Events may be player-specific, drawing player's planet-specific, ring-wide or system-wide. | Each card must state its scope; this does not adopt every subsequently suggested card or duration. |
| 2026-11-01 | Expand events to 73 unique cards, one copy each: 11 type-specific random Ion Storms; resource variants; 1/2/3 energy and same-device repair variants; ten caches; six type-based energy cards; five caravan offers; retain System cards 13–16. Approve the complete delivered lineup as the provisional deck. | Supersedes the 16-card candidate lineup, two-copy suggestion and player-choice generic Ion Storm. Random fallback selects any functioning device if the named type is absent. Card outcomes are adopted; unconfirmed no-target, scope-interaction and resolution-order conventions remain separate. |
| 2026-11-01 | Reactivation costs energy equal to the number of resource units in the device's fixed broken-device repair recipe, and occurs during opening maintenance. | Supersedes flat three energy and unspecified timing. It restores function, not device health; no repair materials are consumed. The eight-resource allowance remains a material-unit cap. |
| 2026-11-01 | Disabled/deactivated installed devices can still be damaged and physically protect equipment they surround. | They retain occupied hexes until removal; normal exposure/targeting still applies. This does not reactivate abilities: disabled armor cannot intercept. At zero device health, use the existing destroyed-device removal rule. |
| 2026-11-01 | Use only the Rules-tab energy replenishment rates: hydrogen 2, plasma 4, thorium 7 and XM 10 per resource unit. | Energy-rate conflict resolved; remove the competing table from maintained rules rather than retaining selectable alternatives. Device-health repair rates and defensive glyph decisions are separate. |
| 2026-11-02 | Resources use one shared ship cargo pool rather than individual hold assignments. When a cargo hold is destroyed, recalculate remaining capacity; the owner chooses overflow resources to return to the supply. | Resolves resource loss choice and removes per-hold resource transfer bookkeeping. Lost resources are not recoverable wreckage under the current rule. Disabled cargo access was subsequently resolved by the minimum-balance decision below; discovery interactions remain G-09. |
| 2026-11-02 | Disabled or locked cargo spaces set an equal minimum resource balance for spending. Spendable units are resource count minus those spaces, floored at zero; any resource types may be spent above that floor. Gains increase spendability and reactivation lowers the floor. Installed disabled holds retain physical storage. | Replaces per-hold inaccessible-resource tracking and the unadopted functioning-capacity/excess-locked suggestion. No resource identities are locked. Voluntary use versus forced loss was subsequently resolved below. Incoming-resource overflow was subsequently resolved below. Optional jettisoning outside required overflow, resource-swap transaction timing and discovery interactions remain G-09. |
| 2026-11-02 | Voluntary resource use, including building, repairs, selling and giving, must respect the cargo floor. Forced losses from events, theft or destroyed capacity can take resources below it; disabled cargo is not protected from loss. At or below the floor, no resources can be spent until gains or reactivation permit spending. | Resolves the use-versus-loss distinction. Does not settle optional jettisoning, resource-swap transaction timing or discovery interactions. Incoming-resource overflow was subsequently resolved below. |
| 2026-11-02 | Accept all incoming resources into the shared pool, then let the owner choose old or new resources to discard until cargo is at or below maximum capacity. Discards return to the supply; no separate unload action is needed. | Resolves incoming-resource overflow, including gains while already full. Do not restrict the choice to incoming resources or adopt the take-only-what-fits alternative. Discovery treatment and resource-swap transaction timing remain open. |
| 2026-11-03 | Whether a research or exploration discovery occupies cargo space depends on the individual card and its specifics. | Supersedes the blanket research-discovery cargo rule. Individual requirements and loss consequences for ongoing effects and victory points remain unresolved; no recovery system is established. |
| 2026-11-04 | Adopt the working discovery framework and develop starter card proposals: varied objectives, with objective, cargo, reward and sample-replacement specifics printed per card. | Some samples are replaceable; losing an irreplaceable required sample before reward discards the card for no points. Comparable higher-risk opportunities should pay more. Exact costs, rewards, locations, earned-reward loss and existing set-system integration remain unsettled. |
| 2026-11-04 | Keep d20 resource gathering and use the existing Gas Analyzer for atmospheric sensing. | No gas-resource deck or duplicate atmosphere-sensor device. A later decision below adopts the selection ability and four starter-card sensor additions; this earlier decision only chose the existing sensor and d20 system. |
| 2026-11-04 | Gas Analyzer may spend 1 energy once per Harvest to roll three possible d20 resource results and choose one instead of one normal result. Four starter discoveries gain named sensor requirements and +1 VP. | No extra Harvest or three rewards. Existing bonus/modifier interactions remain open; other starter-card specifics and the other six cards are not finalized. |
| 2026-11-04 | Accept the separate 20-card discovery selection as the working baseline, including its listed costs, rewards, cargo and sample conventions. | Values remain subject to playtesting. See [discovery catalog](discovery-cards.md). Research/exploration deck assignment, set scoring and remaining timing/cargo interactions stay open; this does not approve all earlier starter designs. |
| 2026-11-04 | Completed discoveries move into a cargo-free completed collection and retain earned points and set credit despite later cargo damage/loss. Associated samples may be discarded after completion. | Sample disposal is optional, not required. Retained samples' cargo/further uses, ongoing effects and detailed set-scoring timing remain open. Source: `Sentinel_b0c8a06d146481918e896b0b148d77a9`. |
| 2026-12-08 | Keep Research and Exploration discovery sets separate. Only completed cards of that type count toward its sets. | Supersedes the workbook's mixed-type sets. Card assignments, set sizes and scoring details remain open (G-12). |

## Source and precedence

Primary source: the designer's `Game Mechanics.xlsx` (10 worksheets; uploaded
2026-10-31). Physical evidence: `Unstable Space.zip` (ship/module meshes, ring gears,
board components and gear notes), plus the designer's printed-board and ship-layout
images. Discussion decisions from 2026-10-31 through 2026-11-04 override conflicting
workbook text as logged above. Original imports provide historical provenance. The maintained rules govern
subsequent decisions; the source workbook energy entries must match the selected rates without
changing its separate device-health values.

Workbook references in these documents are provenance, not repository file links.
The workbook's custom `0-Space` font uses letters/digits as symbols: resource codes
`h/p/i/t/z/e` mean hydrogen/plasma/iron/titanium/thorium/exotic matter. The glyph `6`
denotes energy/recharge, not the number six in an equipment cost. The defensive
glyph `f` still needs confirmation. Card-layout sketches outside the main tables
and `Random Ideas!A1` are not adopted rules.

Current terminology maps workbook `Equipment!G` / historical “Armor” and glyph `a`
to **device health**. `Rules!B15` explicitly places its tracking slots on the
equipment card. This rename does not change any numeric health value, repair
recipe, armor-interception rule, or unrelated game. Historical workbook terminology is mapped here rather than globally renamed in
the source file; current rules and future card text use device health.

## Superseded device-health rates

**Historical provenance only:** `Rules!B49:F52` formerly restored 3 health per
iron, 6 per titanium, 4 per thorium and 10 per exotic matter. The designer selected
`Resources!D4:D8` rates of **1/2/3/6** for partial installed-device repairs on
2026-11-01. Do not treat the old values as selectable alternatives.

The briefly selected fixed-price-for-all approach was paused for reconsideration
and replaced by the hybrid rule before that repair change was integrated: fixed recipes rebuild broken
equipment at full health, while partial damage uses the selected point rates.
The separate energy-rate decision is recorded above and in the current rules.
Defensive glyph `f` remains G-07. Imported workbook material is historical
provenance, not an alternative current rules source. Any maintained source
workbook energy entries must use the selected current energy rates.

