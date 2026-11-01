# Disabling equipment

**Approved provisional baseline, 2026-11-01.** The designer accepted all five
devices below, including their initial costs, effects and limits. They are now
part of the current 42-device catalog, not entries in the original workbook.
Device health, footprint, VP, prerequisites, market category and deck quantities
remain to be assigned before complete cards can be produced.

## Current disabling devices

Read [disabling-equipment.csv](disabling-equipment.csv) for current recipes,
activation costs, effects and limits.

Approved common boundaries:

- These modules operate only during an otherwise legal Attack action and do not
  establish new range or targeting rights.
- Each module may be used at most once during its owner's turn, spending
  its activation energy cost. This does not silently restrict existing EMP Missiles.
- A disable-only effect cannot select an already disabled device. A destroyed
  recipient goes to the damaged pile, not a disabled state as well.
- There is no automatic timed reset. Reactivate during opening maintenance by
  paying energy equal to the fixed repair recipe's resource-unit total, as recorded
  in the [repair table](equipment-repair-costs.csv). This restores function, not
  device health; it does not consume the recipe materials.
- These rules do not bypass shields by implication; shield interactions,
  non-player status effects and exact firing order remain to be settled.
- Their device-health capacity, footprint, VP, prerequisite and deck quantities
  remain unfinished. Costs are an approved provisional balance baseline, not tested values.

### Disable-only

1. **Sabotage Drone (Drone):** build 1 plasma + 2 iron + 1 titanium; repair
   1 iron + 1 titanium. Activate for 2 energy. Choose exposed functional equipment;
   normal armor interception may redirect it, then disable the actual recipient.
   No device-health damage.
2. **Disruption Scanner (Electronic Warfare):** build 1 plasma + 1 iron +
   1 titanium; repair 1 plasma. Activate for 1 energy. Disable one exposed
   functional Sensor or future Targeting-tagged device. The signal bypasses
   armor interception, but cannot select an enclosed device. No health damage.
3. **Power Disruptor (Electronic Warfare):** build 1 hydrogen + 1 plasma +
   1 iron + 1 thorium; repair 1 plasma + 1 thorium. Activate for 2 energy. Attempt
   to disable an exposed Power or Propulsion device. Normal armor interception
   blocks the signal with no damage or disabling to either module. Otherwise the
   selected device is disabled. Current possible targets include Solar Array,
   Nuclear Engine, Plasma Engine and Space Folder.

### Damage plus disabling

4. **Arc Cannon (Weapon; energy damage):** build 2 plasma + 1 iron + 1 titanium +
   1 thorium; repair 1 plasma + 1 iron. Activate for 2 energy. Deal 1 energy-type
   damage through normal armor interception. If the actual recipient loses health
   and survives, roll a d6: 5–6 disables that same device.
5. **System Breacher (Weapon; kinetic damage):** build 1 hydrogen + 2 iron +
   2 titanium; repair 1 iron + 1 titanium. Activate for 2 energy. Deal 1 kinetic
   damage through normal interception. If the actual recipient was already below
   full health before the hit, loses health and survives, disable it. This rewards
   attacking an already weakened system rather than adding another random roll.

All repair totals are floor(build-resource total / 2). The five recipes have been
added to the 37 existing recipes, bringing the current repair catalog to 42 names.

## Balance caveat

Existing EMP Missiles already give +2 kinetic damage and an automatic chosen
player-device disable per Attack action for a four-resource build, with a Pirate
reputation prerequisite but no written activation-energy cost. The new modules'
limits can therefore make these additions weaker than EMP; that is an explicit
balance question, not a reason to silently change EMP. Review repeatable EMP and
multiple disabling-module combinations before playtesting lockout-heavy builds.

Overcharge was not accepted by the designer. Unstable Technology remains a
potential discovery idea only. Neither is an assigned current device.

Ion Storm and the arrival-event procedure have also been accepted. Ion Storm
is an event, not equipment; see [events](events.md).
