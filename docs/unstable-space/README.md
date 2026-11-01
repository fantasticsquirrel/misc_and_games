# Unstable Space design record

This folder is the maintained rules reference for Unstable Space, an unfinished
board-game design. It is not an implemented game or a release announcement.
Current baseline: **2026-11-01**.

- [Rules](rules.md): confirmed decisions incorporated into the original workbook
  rules, with inherited or unresolved material labelled.
- [Equipment repair costs](equipment-repair-costs.csv): the 36 approved original
  recipes plus Armor Reinforcement's initial recipe, with build costs and provenance.
- [New equipment](equipment-additions.md): requested additions beyond the workbook.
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
5. Keep source cell references when copying workbook material. If two source
   entries disagree, preserve the disagreement in the gap list until resolved.
6. Review a documentation-only diff before committing. Do not change game code,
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
| 2026-11-01 | EMP's disabling effect bypasses armor interception. | Does not decide targeting completely enclosed equipment, EMP Missiles' separate kinetic-damage routing, shields or other disabling effects. New disabling-mechanic ideas remain proposals in the gap tracker. |

## Source and precedence

Primary source: the designer's `Game Mechanics.xlsx` (10 worksheets; uploaded
2026-10-31). Physical evidence: `Unstable Space.zip` (ship/module meshes, ring gears,
board components and gear notes), plus the designer's printed-board and ship-layout
images. Discussion decisions from 2026-10-31 and 2026-11-01 override conflicting
workbook text as logged above. Original uploads are preserved unchanged.

Workbook references in these documents are provenance, not repository file links.
The workbook's custom `0-Space` font uses letters/digits as symbols: resource codes
`h/p/i/t/z/e` mean hydrogen/plasma/iron/titanium/thorium/exotic matter. The glyph `6`
denotes energy/recharge, not the number six in an equipment cost. The defensive
glyph `f` still needs confirmation. Card-layout sketches outside the main tables
and `Random Ideas!A1` are not adopted rules.

Current terminology maps workbook `Equipment!G` / historical “Armor” and glyph `a`
to **device health**. `Rules!B15` explicitly places its tracking slots on the
equipment card. This rename does not change any numeric health value, repair
recipe, armor-interception rule, or unrelated game. The original uploaded workbook
is archival and unchanged; current rules and future card text use device health.

## Superseded device-health rates

**Historical provenance only:** `Rules!B49:F52` formerly restored 3 health per
iron, 6 per titanium, 4 per thorium and 10 per exotic matter. The designer selected
`Resources!D4:D8` rates of **1/2/3/6** for partial installed-device repairs on
2026-11-01. Do not treat the old values as selectable alternatives.

The briefly selected fixed-price-for-all approach was paused for reconsideration
and replaced by the hybrid rule before integration: fixed recipes rebuild broken
equipment at full health, while partial damage uses the selected point rates.
This choice does not resolve energy recharge or the separate defensive glyph
`f`; those remain G-07. Original workbook files remain archival and unchanged.
