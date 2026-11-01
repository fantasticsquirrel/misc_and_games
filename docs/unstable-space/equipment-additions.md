# Equipment additions beyond the workbook

Current design additions as of **2026-11-01**. These are not attributed to
`Game Mechanics.xlsx`; preserve its original catalog and provenance.

## Armor Reinforcement

Requested by the designer: equipment that improves the armor-interception dice
chance by +1, with appropriate build and repair costs assigned as an initial
balance choice.

| Field | Current design |
| --- | --- |
| Name | Armor Reinforcement |
| Category | Combat / support utility (initial classification) |
| Build recipe | 2 iron + 2 titanium + 1 plasma |
| Total build units | 5 |
| Fixed repair recipe | 1 iron + 1 titanium |
| Total repair units | 2 = floor(5 / 2) |
| Effect | Adds one successful face to armor interception: 1–4 hits touching armor; 5–6 hits the selected equipment. |
| Operation | Passive, ship-wide while installed and functional; no additional activation energy. |
| Limits | Armor must still touch the chosen target. This support module is not itself armor. Only one per equipment name, as for other equipment. |
| Remaining fields | Physical footprint, own armor capacity, VP, prerequisites and deck quantity: not yet assigned (G-14). |

**Why these initial costs:** five resources puts a reusable ship-wide defensive
benefit at the upper end of the existing two-to-five-resource build range. Iron
and titanium supply the structural component, with plasma for the support system.
The fixed two-resource repair follows the accepted overall-half rule and retains
both structural materials. These choices are provisional for playtesting, not a
claim of demonstrated balance or exact costs dictated by the designer.

“+1” improves the armor's success range, rather than literally adding one to the
die result: adding to the die would reduce protection under the existing low-roll
armor rule. Without this module, armor intercepts on three faces; with it, four.
It does not create an armor-interception chance when no armor touches the target.
Other future modifiers' stacking/order/bounds remain unresolved, as do touching
geometry and whether nonfunctional or unexposed armor may intercept.

Use the [static repair table](equipment-repair-costs.csv) during play; do not
recalculate or choose ingredients on each repair. Update the [rules](rules.md),
[gap tracker](gaps.md) and [decision log](README.md#decision-log) together when
finishing or changing this card.
