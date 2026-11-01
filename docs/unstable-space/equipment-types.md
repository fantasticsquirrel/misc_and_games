# Assigned equipment types

The designer delegated the initial 37-device functional-type assignments on
2026-11-01 and subsequently approved five disabling devices with their types.
The [catalog](equipment-types.csv) covers all 42 current equipment names. Types
are separate from original market categories and do not change device health,
build/repair recipes, abilities or physical footprints.

## Assigned type definitions

- **Weapon:** produces direct attack damage. Damage-type tags distinguish energy,
  kinetic, plasma and variable damage. EMP also has the disabling tag.
- **Sensor:** improves resource analysis/scanning rolls. Current names: Mining
  sensors, Geologic Scanners, Gas Analyzer, Fluid Density Scanner, Universal Scanner.
- **Extractor:** performs additional mining or harvesting.
- **Drone:** a separate deployed/operated unit or drone-assisted resource ability.
  A Drone type alone grants no extra action, movement or independent piece.
- **Propulsion:** changes movement cost or movement capability.
- **Cargo:** provides resource storage.
- **Armor:** can intercept hits under the current adjacency/interception rules.
  Only Armor Plating and Heavy Armor Plating currently have this type.
- **Power:** generates usable energy.
- **Support:** modifies another system's effect. Tags distinguish weapon boosters
  from Armor Reinforcement's interception modifier.
- **Electronic Warfare:** disruption, concealment or signal-control effects.
  The existing Scanner Disruption Array avoids events/attacks; it does not become
  a disabling weapon or Sensor merely because its name contains 'Scanner'.
- **Fabricator:** converts or duplicates materials; currently Resource Replicator.

Use the exact device names in [equipment-types.csv](equipment-types.csv). One primary
functional type plus descriptive tags avoids category sprawl. Tags are explicit
matching labels, not automatic abilities. The reserved future **Targeting** tag
has no current member; damage boosters are not aiming systems. A future effect
that targets Sensors therefore has five current eligible equipment names.

**Armored Cargo Hold is Cargo, not Armor.** Its high device health does not grant
interception. Armor Reinforcement is Support, not Armor. Weaponized Cargo Hold
remains Cargo because its source '+1 p per attack' needs clarification before any
Weapon/damage tag can be justified.

## Updating types

Keep one row per current equipment name and match the [repair catalog](equipment-repair-costs.csv).
Choose one primary functional type and explicit descriptive tags. Do not infer
abilities from a tag or add proposal-only devices to this current catalog. Record
new approved devices in both catalogs only after their status is clear.
