# Unstable Space design record

This folder is the maintained rules reference for Unstable Space, an unfinished
board-game design. It is not an implemented game or a release announcement.
Current baseline: **2026-11-01**.

- [Rules](rules.md): confirmed decisions incorporated into the original workbook
  rules, with inherited or unresolved material labelled.
- [Equipment repair costs](equipment-repair-costs.csv): the 36 approved static
  recipes, including original build recipes and source cells.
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
| 2026-11-01 | Attacker chooses exposed equipment. If armor touches it, roll after declaration: 1–3 hits armor, 4–6 hits the target. Destroying equipment loses leftover damage; future attacks that turn may target newly exposed equipment. | Supersedes the random d6 damage-location roll. Multiple touching armor selection, definition of touching and later-weapon versus later-action timing remain open in G-04/G-05. |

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
