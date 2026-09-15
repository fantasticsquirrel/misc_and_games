# Breakout and Snake: research and selected improvements

## What the references support

- Atari's Breakout: Recharged combines an endless arcade mode, authored challenges, multiball and explosive power-ups.[1]
- Shatter Remastered Deluxe uses distinct worlds, changing level challenges, special attacks and multiple rulesets rather than only increasing ball speed.[3]
- Snake Rivals separates Classic, Battle Royale and Gold Rush and provides tactical power-ups; its online/account/monetization model is deliberately not adopted here.[2]
- The community Snake II guide documents maze variants, selectable speed, wraparound on the no-maze board and short-lived bonus food.[4]

## Current-code gaps and design decisions

Code baseline: `967dc4d6b49907c8d602adb83357c8c3f21ce98c`. These observations and decisions are our own, not claims made by the reference games.

Breakout already has five catchable powers, sound collision/lifecycle rules and screen-fit controls. Its repeating wall and single scoring loop offer little tactical variety. Preserve Classic and add **Arcade** with six repeating, differently shaped layouts, two-hit armored bricks, explosive adjacent-brick chains and a bounded combo multiplier reset by paddle contact/life loss. Keep all five original powers in every board. Add a short truthful launch-path guide while the ball is attached; no flashes, particle overload or extra live controls.

Snake already has a stable 18×18 Classic ruleset and three paces. Preserve it and add:
- **Power Run:** Slow, Shield, Double score and Trim pickups with bounded durations/charges, expiry, distinct symbols and a short optional rules sheet.
- **Survival:** Power Run plus temporary obstacle tiles. Show warnings before activation; never activate on either snake, food/pickup, or immediately in front of a head. Keep counts bounded and available food reachable; skip unsafe spawns.
- **Rival:** Offline AI snake, distinguishable by color and markings, competing for food in a first-to-10-points race. It obeys collision rules and moves at a forgiving cadence. Head-on/body collisions, no-safe-move, shared-food and terminal outcomes need explicit deterministic tests. No multiplayer service or accounts.

Mode selection is an optional, bounded modal, not permanent instruction clutter. Opening pauses; cancel never auto-resumes. Selecting a mode requires an explicit new-game action. Each mode has its own local best-score key; legacy Classic keys and 2048 progress remain untouched. All gameplay remains non-scrolling with 48dp controls, including short landscape and end states.

Not included: boss fights, guns, online play, cosmetics shops, ads, subscriptions, downloaded level packs, or imitation assets from the reference games. These would add complexity without serving this small offline tablet hub.

## Verification boundary

Use deterministic engine tests, native render/lifecycle tests, real browser touch and mode journeys, exact-revision reviews and CI, then signed-APK provenance/manifest/signature/runtime checks. Browser and static checks are not installed-device performance, TalkBack or hardware-Back proof.

## Sources

[1] https://atari.com/products/breakout-recharged
[2] https://play.google.com/pc-store/games/details?hl=en_AU&id=com.supersolid.snake
[3] https://www.nintendo.com/us/store/products/shatter-remastered-deluxe-switch
[4] https://en.wikibooks.org/wiki/Snake_II
