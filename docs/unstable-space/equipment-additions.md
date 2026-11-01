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
| Limits | Functional armor must share a hex edge with the target; corners do not count. Protected armor may intercept; disabled armor cannot. The defender chooses among eligible armor, with one roll per hit regardless of quantity. This support module is not itself armor. Only one per equipment name, as for other equipment. |
| Remaining fields | Physical footprint, own device-health capacity, VP, prerequisites and deck quantity: not yet assigned (G-14). |

**Why these initial costs:** five resources puts a reusable ship-wide defensive
benefit at the upper end of the existing two-to-five-resource build range. Iron
and titanium supply the structural component, with plasma for the support system.
The fixed two-resource repair follows the accepted overall-half rule and retains
both structural materials. These choices are provisional for playtesting, not a
claim of demonstrated balance or exact costs dictated by the designer.

“+1” improves the armor's success range, rather than literally adding one to the
die result: adding to the die would reduce protection under the existing low-roll
armor rule. Without this module, armor intercepts on three faces; with it, four.
It does not create an armor-interception chance when no eligible armor shares an
edge with the target. Interception by protected armor is an explicit exception to
the ordinary exposed-target rule. EMP's disabling effect bypasses armor
interception, including this improved chance; its separate kinetic damage,
enclosed-target eligibility and shield interactions are not resolved by that
exception. Future modifiers' stacking/order/bounds and other disabling effects'
interception rules remain unresolved.

Use the [static repair table](equipment-repair-costs.csv) during play; do not
recalculate or choose ingredients on each repair. Update the [rules](rules.md),
[gap tracker](gaps.md) and [decision log](README.md#decision-log) together when
finishing or changing this card.
