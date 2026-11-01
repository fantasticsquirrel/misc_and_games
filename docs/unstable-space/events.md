# Events

**Approved provisional baseline, 2026-11-01:** arrival checks, four event scope
types, and the expanded [73-card deck](event-deck.md) / [card table](event-deck.csv),
with **one copy of each unique card**. This supersedes the former 16-card candidate
lineup and suggested two-copy composition. The complete expanded lineup was
accepted after review; shared edge-case conventions remain separately labelled.

## Arrival procedure

1. After a ship finishes arriving at a planet, provide its Scanner Disruption
   Array activation opportunity **before** the event check.
2. If not avoiding the event, roll a d6. On **1**, draw and resolve an event card.
   On 2–6, no event is drawn.
3. With Space Folder, check only at the **final** stop, not the intermediate stop.
4. Do not make an arrival check merely because orbital rotation carries a ship
   with its planet.

Scanner Disruption's existing energy cost and other limitations remain in effect;
this timing does not make it free. The intermediate-stop exemption is also
consistent with Space Folder's original effect.

## Four scope types

- **Player:** specific to the player who drew the card / their ship, as the card
  specifies.
- **Planet:** specific to the planet occupied by the player who drew it. The card
  states which ships, resources or other features there are affected.
- **Ring:** a ring-wide effect; each card must identify the affected ring and its
  subjects rather than implying that all event types affect everything there.
- **System:** system-wide effects, with the affected subjects stated on the card.

These scope types are confirmed. They do not by themselves establish duration,
automatic damage, effects on non-player ships, or how persistent areas move with
orbital rotation. Those details belong on each approved card.

## Ion Storm type variants

**Scope: Player.** There is one Ion Storm for each of the 11 primary equipment
types. Randomly choose a functioning device of the card's named type on the
arriving ship and disable it. If the ship has no eligible device of that type,
randomly choose a functioning device of any type on that ship instead. Selection
is **not player choice**; this supersedes the original generic Ion Storm.

This is an environmental event, not device-health damage. No new free
reactivation or automatic expiry is granted. Types come from the
[current equipment catalog](equipment-types.csv), not device health or market
category: Armored Cargo Hold remains Cargo; Armor Reinforcement remains Support.

Uniform selection among eligible devices (rather than hexes) is the initial
randomization convention. No functioning device at all giving no effect is a
**proposed edge-case default**, not a separately confirmed decision. Eligibility
of enclosed equipment and basic permanent systems, shield/armor interaction and
wide-area Scanner Disruption handling remain open.

## Deck contents and status

There are 30 Player, 19 Planet, 20 Ring and 4 System cards, one copy each. The
approved card table fixes each card's effect, including resource/type variants,
1/2/3-point energy or repair variants, ten caches and five caravan offers. Repair
Buoy points on a given card must all go onto the same equipment. The four former
System cards (13–16) retain their names and effects.

Use the card's stated scope and effect. The deck document marks common
resolution-order, no-target and non-player applicability conventions separately;
approval of the card lineup does not silently settle those implementation gaps.

## Source provenance

- `Rules!A132`: discovery cards may have immediate or lasting effects.
- `Equipment!F29`: Scanner Disruption Array can be activated immediately after a
  move to avoid triggering events, besides its stated attack immunity.
- `Equipment!F27`: Space Folder's intermediate stop has no actions or events.
- The equipment symbol legend names Plasma Storm; a legend entry alone supplies
  no storm timing, deck or damage rule.

Those source hooks did not define a complete event system. The arrival procedure
and Ion Storm above are later accepted design decisions, not inferred workbook
rules. Deck size, one-copy composition and the listed effects are now settled
provisionally. Empty-deck handling, discard/reshuffle, future persistent effects
and remaining interaction conventions are tracked in [G-15](gaps.md).

Overcharge was not accepted. Unstable Technology remains a potential discovery
idea only, not an automatic event-deck addition.
