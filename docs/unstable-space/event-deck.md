# Unstable Space event deck — approved provisional baseline

**73 distinct cards, one copy of each.** This replaces the earlier two-copies-per-card suggestion.

See the [machine-readable deck](event-deck.csv) for unique IDs and one-copy counts,
and [event procedure](events.md) for approved timing and targeting decisions.

The designer approved this complete 73-card lineup on 2026-11-01 after reviewing
the expanded deck. All listed card effects, including the initially assigned cache
outcomes, type-based energy events and caravan offers, are the current provisional
balance baseline. They are not playtest-proven. Common edge-case conventions below
remain explicitly separate from that card approval.

## Deck totals

| Family | Cards |
| --- | ---: |
| Ion Storm | 11 |
| Salvage Cache | 6 |
| Sealed Cache | 10 |
| Electrical Short | 3 |
| Planetary Resource Find | 6 |
| Plasma Storm | 3 |
| Repair Buoy | 3 |
| Cargo Inspection | 7 |
| Solar Wind | 3 |
| Ring Resource Find | 6 |
| Type-Based Energy Event | 6 |
| Trade Caravan | 5 |
| System Event | 4 |
| **Total** | **73** |

## Initial resolution conventions — review status

The following common conventions are initial implementation/balance proposals unless
expressly confirmed in [events](events.md); they do not close the remaining
interaction gaps. In particular, player-only scope handling, resolution order,
basic-system eligibility, and no-eligible-target handling still need confirmation.

- Player events affect the arriving player ship. Planet and ring events affect player ships present at the arrival planet/ring when drawn; system events affect all player ships. NPC applicability remains a separate decision.
- Every effect is immediate. No event grants movement or an extra event draw. Resolve affected ships independently in normal player order, starting with the drawing player.
- Energy cannot go below zero or above capacity. Optional resource gains require cargo space. Trades require the complete payment and capacity after payment; do not chain offers.
- Repair points on each card go onto one installed, non-broken device per affected ship. They do not reactivate disabled equipment, rebuild broken equipment or exceed full device health. Excess is lost.
- Ion Storm selection is uniform among eligible functioning installed devices of the named PRIMARY type. If none qualify, select uniformly from all functioning installed devices on that ship. No eligible device at all gives no effect; this last no-target convention is explicitly proposed. No player selects the victim.
- High device health does not make Armored Cargo Hold Armor; Armor Reinforcement is Support. The 42-device catalog supplies all 11 primary types.
- Wider-area event avoidance, affected disabled-cargo access, supply exhaustion, and generic drawing-player/NPC scope edge cases remain tracked rules questions; these cards do not silently resolve them.

## Full lineup

### Player

| ID | Card | Effect |
| --- | --- | --- |
| ION-WEAPON | Ion Storm: Weapon | Randomly select one functioning installed Weapon device on the arriving ship and disable it. If no eligible Weapon exists, randomly select one functioning installed device of any type on that ship and disable it. |
| ION-SENSOR | Ion Storm: Sensor | Randomly select one functioning installed Sensor device on the arriving ship and disable it. If no eligible Sensor exists, randomly select one functioning installed device of any type on that ship and disable it. |
| ION-EXTRACTOR | Ion Storm: Extractor | Randomly select one functioning installed Extractor device on the arriving ship and disable it. If no eligible Extractor exists, randomly select one functioning installed device of any type on that ship and disable it. |
| ION-DRONE | Ion Storm: Drone | Randomly select one functioning installed Drone device on the arriving ship and disable it. If no eligible Drone exists, randomly select one functioning installed device of any type on that ship and disable it. |
| ION-PROPULSION | Ion Storm: Propulsion | Randomly select one functioning installed Propulsion device on the arriving ship and disable it. If no eligible Propulsion exists, randomly select one functioning installed device of any type on that ship and disable it. |
| ION-CARGO | Ion Storm: Cargo | Randomly select one functioning installed Cargo device on the arriving ship and disable it. If no eligible Cargo exists, randomly select one functioning installed device of any type on that ship and disable it. |
| ION-ARMOR | Ion Storm: Armor | Randomly select one functioning installed Armor device on the arriving ship and disable it. If no eligible Armor exists, randomly select one functioning installed device of any type on that ship and disable it. |
| ION-POWER | Ion Storm: Power | Randomly select one functioning installed Power device on the arriving ship and disable it. If no eligible Power exists, randomly select one functioning installed device of any type on that ship and disable it. |
| ION-SUPPORT | Ion Storm: Support | Randomly select one functioning installed Support device on the arriving ship and disable it. If no eligible Support exists, randomly select one functioning installed device of any type on that ship and disable it. |
| ION-ELECTRONIC-WARFARE | Ion Storm: Electronic Warfare | Randomly select one functioning installed Electronic Warfare device on the arriving ship and disable it. If no eligible Electronic Warfare exists, randomly select one functioning installed device of any type on that ship and disable it. |
| ION-FABRICATOR | Ion Storm: Fabricator | Randomly select one functioning installed Fabricator device on the arriving ship and disable it. If no eligible Fabricator exists, randomly select one functioning installed device of any type on that ship and disable it. |
| SALVAGE-H | Hydrogen Salvage Cache | The arriving ship may take 1 hydrogen if cargo has room. |
| SALVAGE-P | Plasma Salvage Cache | The arriving ship may take 1 plasma if cargo has room. |
| SALVAGE-I | Iron Salvage Cache | The arriving ship may take 1 iron if cargo has room. |
| SALVAGE-TI | Titanium Salvage Cache | The arriving ship may take 1 titanium if cargo has room. |
| SALVAGE-TH | Thorium Salvage Cache | The arriving ship may take 1 thorium if cargo has room. |
| SALVAGE-XM | Exotic Matter Salvage Cache | The arriving ship may take 1 exotic matter if cargo has room. |
| CACHE-01 | Sealed Cache | The drawing player may leave this cache unopened. If opened, roll a d6: 1–3: The arriving ship loses 1 energy. 4–6: The arriving ship may take 1 titanium if cargo has room. |
| CACHE-02 | Hydrogen Canister | The drawing player may leave this cache unopened. If opened, roll a d6: 1–3: The arriving ship loses 1 energy. 4–6: The arriving ship may take up to 2 hydrogen, limited by available cargo room. |
| CACHE-03 | Plasma Vessel | The drawing player may leave this cache unopened. If opened, roll a d6: 1–3: The arriving ship loses 2 energy. 4–6: The arriving ship may take 1 plasma if cargo has room. |
| CACHE-04 | Iron Locker | The drawing player may leave this cache unopened. If opened, roll a d6: 1–3: The arriving ship loses 1 energy. 4–6: The arriving ship may take up to 2 iron, limited by available cargo room. |
| CACHE-05 | Titanium Vault | The drawing player may leave this cache unopened. If opened, roll a d6: 1–3: The arriving ship loses 2 energy. 4–6: The arriving ship may take up to 2 titanium, limited by available cargo room. |
| CACHE-06 | Thorium Case | The drawing player may leave this cache unopened. If opened, roll a d6: 1–3: The arriving ship loses 2 energy. 4–6: The arriving ship may take 1 thorium if cargo has room. |
| CACHE-07 | Exotic Containment Casket | The drawing player may leave this cache unopened. If opened, roll a d6: 1–3: The arriving ship loses 3 energy. 4–6: The arriving ship may take 1 exotic matter if cargo has room. |
| CACHE-08 | Battery Crate | The drawing player may leave this cache unopened. If opened, roll a d6: 1–3: The arriving ship loses 1 energy. 4–6: The arriving ship gains up to 3 energy, without exceeding its capacity. |
| CACHE-09 | Repair-Kit Crate | The drawing player may leave this cache unopened. If opened, roll a d6: 1–3: The arriving ship loses 1 energy. 4–6: Restore up to 2 device health to one installed, non-broken device chosen by its owner; excess is lost. |
| CACHE-10 | Mixed Supply Pod | The drawing player may leave this cache unopened. If opened, roll a d6: 1–3: The arriving ship loses 2 energy. 4–6: Choose a supply pair: 1 hydrogen and 1 plasma, or 1 iron and 1 titanium. Take as much of that chosen pair as cargo room permits. |
| SHORT-1 | Electrical Short: 1 Energy | The arriving ship loses 1 stored energy, stopping at zero. |
| SHORT-2 | Electrical Short: 2 Energy | The arriving ship loses 2 stored energy, stopping at zero. |
| SHORT-3 | Electrical Short: 3 Energy | The arriving ship loses 3 stored energy, stopping at zero. |

### Planet

| ID | Card | Effect |
| --- | --- | --- |
| PLANET-FIND-H | Hydrogen Vent | Each player ship on the arrival planet may take 1 hydrogen if cargo has room. |
| PLANET-FIND-P | Plasma Upwelling | Each player ship on the arrival planet may take 1 plasma if cargo has room. |
| PLANET-FIND-I | Iron Deposit | Each player ship on the arrival planet may take 1 iron if cargo has room. |
| PLANET-FIND-TI | Titanium Deposit | Each player ship on the arrival planet may take 1 titanium if cargo has room. |
| PLANET-FIND-TH | Thorium Deposit | Each player ship on the arrival planet may take 1 thorium if cargo has room. |
| PLANET-FIND-XM | Exotic Matter Anomaly | Each player ship on the arrival planet may take 1 exotic matter if cargo has room. |
| PLASMA-STORM-1 | Plasma Storm: 1 Energy | Each player ship on the arrival planet loses 1 stored energy, stopping at zero. |
| BUOY-1 | Repair Buoy: 1 Health | Each player ship on the arrival planet restores up to 1 device health to ONE installed, non-broken device chosen by its owner. |
| PLASMA-STORM-2 | Plasma Storm: 2 Energy | Each player ship on the arrival planet loses 2 stored energy, stopping at zero. |
| BUOY-2 | Repair Buoy: 2 Health | Each player ship on the arrival planet restores up to 2 device health to ONE installed, non-broken device chosen by its owner. |
| PLASMA-STORM-3 | Plasma Storm: 3 Energy | Each player ship on the arrival planet loses 3 stored energy, stopping at zero. |
| BUOY-3 | Repair Buoy: 3 Health | Each player ship on the arrival planet restores up to 3 device health to ONE installed, non-broken device chosen by its owner. |
| INSPECT-ANY | Cargo Inspection: General | Each player ship on the arrival planet discards 1 carried resource chosen by its owner, if it has any. |
| INSPECT-H | Hydrogen Inspection | Each player ship on the arrival planet discards 1 hydrogen if it carries any. A ship with none is unaffected. |
| INSPECT-P | Plasma Inspection | Each player ship on the arrival planet discards 1 plasma if it carries any. A ship with none is unaffected. |
| INSPECT-I | Iron Inspection | Each player ship on the arrival planet discards 1 iron if it carries any. A ship with none is unaffected. |
| INSPECT-TI | Titanium Inspection | Each player ship on the arrival planet discards 1 titanium if it carries any. A ship with none is unaffected. |
| INSPECT-TH | Thorium Inspection | Each player ship on the arrival planet discards 1 thorium if it carries any. A ship with none is unaffected. |
| INSPECT-XM | Exotic Matter Inspection | Each player ship on the arrival planet discards 1 exotic matter if it carries any. A ship with none is unaffected. |

### Ring

| ID | Card | Effect |
| --- | --- | --- |
| SOLAR-1 | Solar Wind: 1 Energy | Each player ship in the arrival ring gains up to 1 stored energy without exceeding its capacity. |
| SOLAR-2 | Solar Wind: 2 Energy | Each player ship in the arrival ring gains up to 2 stored energy without exceeding its capacity. |
| SOLAR-3 | Solar Wind: 3 Energy | Each player ship in the arrival ring gains up to 3 stored energy without exceeding its capacity. |
| RING-FIND-H | Drifting Hydrogen | Each player ship in the arrival ring may take 1 hydrogen if cargo has room. |
| RING-FIND-P | Plasma Cloud | Each player ship in the arrival ring may take 1 plasma if cargo has room. |
| RING-FIND-I | Iron Dust | Each player ship in the arrival ring may take 1 iron if cargo has room. |
| RING-FIND-TI | Titanium Dust | Each player ship in the arrival ring may take 1 titanium if cargo has room. |
| RING-FIND-TH | Thorium Dust | Each player ship in the arrival ring may take 1 thorium if cargo has room. |
| RING-FIND-XM | Exotic Matter Trace | Each player ship in the arrival ring may take 1 exotic matter if cargo has room. |
| TYPE-EVENT-1 | Sensor Echo | Each player ship in the arrival ring loses 1 stored energy per functioning Sensor device it has, to a maximum of 2 energy per ship. |
| TYPE-EVENT-2 | Sensor Harmony | Each player ship in the arrival ring gains 1 stored energy per functioning Sensor device it has, to a maximum of 2 energy per ship. |
| TYPE-EVENT-3 | Engine Resonance | Each player ship in the arrival ring gains 1 stored energy per functioning Propulsion device it has, to a maximum of 2 energy per ship. |
| TYPE-EVENT-4 | Drive Interference | Each player ship in the arrival ring loses 1 stored energy per functioning Propulsion device it has, to a maximum of 2 energy per ship. |
| TYPE-EVENT-5 | Power Synchronization | Each player ship in the arrival ring gains 1 stored energy per functioning Power device it has, to a maximum of 2 energy per ship. |
| TYPE-EVENT-6 | Auxiliary Drain | Each player ship in the arrival ring loses 1 stored energy per functioning Support device it has, to a maximum of 2 energy per ship. |
| TRADE-1 | Trade Caravan: Common Exchange | Each player ship in the arrival ring may make ONE of the following exchanges: Exchange 1 hydrogen, plasma, iron or titanium for 1 different resource from that same list. |
| TRADE-2 | Trade Caravan: Gas Broker | Each player ship in the arrival ring may make ONE of the following exchanges: Exchange 2 hydrogen for 1 plasma, OR 1 plasma for 2 hydrogen. |
| TRADE-3 | Trade Caravan: Metal Broker | Each player ship in the arrival ring may make ONE of the following exchanges: Exchange 2 iron for 1 titanium, OR 1 titanium for 2 iron. |
| TRADE-4 | Trade Caravan: Reactor Supplier | Each player ship in the arrival ring may make ONE of the following exchanges: Exchange any 2 hydrogen/plasma/iron/titanium resources (the same or different types) for 1 thorium, OR exchange 1 thorium for any 2 resources from that common list. |
| TRADE-5 | Trade Caravan: Exotic Merchant | Each player ship in the arrival ring may make ONE of the following exchanges: Exchange 1 thorium AND 1 titanium for 1 exotic matter, OR exchange 1 exotic matter for 1 thorium AND 1 titanium. |

### System

| ID | Card | Effect |
| --- | --- | --- |
| SYSTEM-13 | Stellar Recharge | Every player ship gains up to 1 stored energy. |
| SYSTEM-14 | Subspace Shock | Every player ship loses 1 stored energy. |
| SYSTEM-15 | Emergency Repair Broadcast | Every player ship restores 1 device health to one installed, non-broken device chosen by its owner. |
| SYSTEM-16 | Fuel Contamination | Each player ship carrying hydrogen or plasma discards 1 hydrogen or 1 plasma, chosen by its owner. |

## Initial balance checks

- System cards 13–16 preserve their previous names and effects exactly.
- No duplicate copies or cosmetic duplicate names are used as extra cards. Each requested numeric/resource/type variant has its own card identity.
- Rare-resource gains and the Reactor/Exotic trade offers need playtesting against the eventual economy. Fixed one-off exchanges are not an unlimited market.
- Cache opening is optional; a ship with no stored energy risks little on loss outcomes. This is an explicit balance consideration, not an unstated new penalty.
- Unstable Technology remains a potential discovery idea, not one of these events.
