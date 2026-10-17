# Capture the Globe: Regions view

Use **Regions** below the map to see region fills and stronger region perimeter borders. The horizontally scrollable legend lists each region's authored bonus, your owned/total territories and complete controller. Tap a card again to clear its highlight; **Owners** also clears it. Troop markers retain owner colors and territory actions remain available. Zoom, pinch, pan and Fit work in either view.

Offline progress follows the current seat. LAN progress follows the authenticated viewer, not the current turn; spectators see public per-seat counts instead of a misleading “You”. All counts, memberships and bonuses derive from the registered model and public territory state. No rules, bonus values, geography or map versions changed.

## Security review

- OWASP A01/A04: presentation-only derived state; controls do not dispatch game commands. Existing server authorization and disabled territory controls are unchanged. Region inspection remains available to spectators and while action-disabled.
- A03: names render through React Native text (`Copy`), never HTML insertion, executable markup or URL interpolation. No `dangerouslySetInnerHTML`, secrets, private hands/decks, or extra network requests.
- A02/A05–A10: no crypto, transport, config, dependencies, credentials, persistence, logging or backend changes. Existing transport/authorization boundaries retained; no new external attack surface.

## Verification

Four affected region/helper/offline-screen/remote-match suites: 39 passing tests. Gesture helper suite: 2 passing tests. Mobile TypeScript, web export and Android export passed. Actual Chromium touch smoke on phone/tablet in Shattered Regions mode verifies toggle/legend no troop mutation, pinch, pan, Fit and independent selection. No device-install verification claimed. UI evidence and exact paths/hashes: `/tmp/capture-globe-regions-view-report.md`.
