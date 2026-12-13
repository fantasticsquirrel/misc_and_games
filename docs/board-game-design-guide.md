# Board-game design and implementation guide

This is the reusable design reference for adding board games to Little Game Hub. It records **implemented patterns and the reasons behind them**, rather than prescribing Capture the Globe's rules for every future game.

**Released reference baseline:** source commit `8b6e9496eb6721f7d94ee36ea94c75747d79d444` (Android test.10; Ubuntu host test.11), reviewed November 1, 2026. Current source also includes the platform-safe popup, narrow-phone map-space and edge-target corrections described below; those source changes do not constitute a new APK release. Update this guide when a shared contract or deliberate design decision changes. Source and tests are authoritative; older plans and release examples may describe earlier behavior. This document is not a claim that every device, frame-rate target, or network topology has been certified.

## Contents

1. [Design principles](#1-design-principles)
2. [Architecture and module boundaries](#2-architecture-and-module-boundaries)
3. [State, persistence and lifecycle](#3-state-persistence-and-lifecycle)
4. [Mobile interaction and compact popups](#4-mobile-interaction-and-compact-popups)
5. [Sharp map rendering and performance](#5-sharp-map-rendering-and-performance)
6. [Map content, styles and information hierarchy](#6-map-content-styles-and-information-hierarchy)
7. [Optional rules and presets](#7-optional-rules-and-presets)
8. [Computer players](#8-computer-players)
9. [LAN authority, security and hosting](#9-lan-authority-security-and-hosting)
10. [Testing and release boundaries](#10-testing-and-release-boundaries)
11. [New-board-game checklist](#11-new-board-game-checklist)
12. [Source map and maintenance](#12-source-map-and-maintenance)

## 1. Design principles

- **Offline first, native, tablet friendly.** The Expo/React Native app is not a WebView. Local pass-and-play and computer opponents must not require an account or network. Optional LAN play is private-household hosting, not cloud matchmaking.
- **The board is the primary surface.** Fit gameplay to measured available space, including safe areas, controls and orientation. Do not put the whole game in a scrolling page. Small screens and large text may require a dialog-body scrolling fallback; never clip confirmation controls to claim a no-scroll layout.
- **Inspect before committing.** Show legal targets and prospective troop/result changes, but only explicit authorized commands change the game. Opening, closing or minimizing a panel is not a game action.
- **One set of rules, several presentations.** Keep rule validation outside React. Reuse the authoritative engine in local and hosted modes, with independent presentation/preferences. Spectators and inactive players can inspect permitted information without taking control of the active player's camera or turn.
- **Clarity beats decoration.** Exact counts, ownership, legal actions, current actor and pending obligations remain readable. Use shapes, text and accessible names as well as color. Visual styles must never change map geometry, adjacency, legal moves or saved-game meaning.
- **Preserve people's games.** Leaving a game is not restarting it. New-game confirmation replaces only the intended game. Storage/network errors must be visible and retryable, never reported as success.
- **Evidence is layered.** Pure rules tests, native component tests, web screenshots, JS bundles, signed packages and actual-device testing establish different things. Do not describe one as proof of all the others.

## 2. Architecture and module boundaries

There are **two distinct `GameModule` interfaces**. Do not confuse library registration with hosted rules registration.

### App/library module

[`mobile/src/games/types.ts`](../mobile/src/games/types.ts) defines the UI module: `id`, `title`, `accent`, native `Screen`, native `Preview`, and required `session` codec; optional `immersive`, `description` and `showBest`. [`registry.ts`](../mobile/src/games/registry.ts) supplies the library entries. The screen receives `GameProps` with the store, hydrated data, session registration, Back signal and optional multiplayer client.

Keep game-specific branches out of `App.tsx`. Shared square-board presentation belongs in `mobile/src/components/board-games/`; rules belong in a pure engine. A non-scoring board game must not invent best-score writes. Immersive scenes opt into a headerless shell and explicitly handle their Back signal.

### Authoritative rules module

[`packages/game-core/src/index.ts`](../packages/game-core/src/index.ts) defines the reusable hosted contract:

| Contract | Responsibility |
| --- | --- |
| `manifest` | Stable game ID; separate module, rules and state-schema versions; player-count limits; spectator policy; capability declarations used by compatibility checks. |
| `createGame` | Build a legal initial state from validated settings, seats and injected randomness. |
| `validateState`, `deserializeState`, `serializeState` | Validate and reconstruct canonical state; preserve explicit version envelopes and migrations. Reject unsupported/corrupt data. |
| `getPhase` | Return phase ID plus **eligible and pending actors**, not just one current-player field. A defender response can belong to another actor during an attacker's turn. |
| `availableActions`, `applyAction` | Explain legal choices and enforce them authoritatively. Accepted results contain state/events/scheduled work; rejection messages must not leak private state. |
| `projectState`, `projectEvent` | Produce actor-specific or spectator-safe views. A projected event can be `null` when unauthorized. |
| `getOutcome` | Define completion, winners/losers and eliminated actors consistently. |

Hosted computer seats and lifecycle operations also use `RegisteredGameModule` in `server/src/modules.ts`, which adds optional `chooseComputerAction`, `computerActionBudget`, `isActorActive` and `applyResignation` hooks. Implement the applicable hooks and capability declarations, then test coordinator behavior. A local AI does not automatically enable hosted computer seats; Capture supplies these computer hooks while the current Chess/Checkers hosted adapters do not.

Production modules are registered in [`server/src/modules.ts`](../server/src/modules.ts). Chess, Checkers and Capture the Globe are the current hosted examples. Capture's stable rules ID is `capture-globe.conquest.v1`; its app/library ID is a separate integration concern. A new game requires both relevant registrations and matching client transport/rendering support, not just a new screen.

Keep JSON data across serialization/projection boundaries. Never persist callbacks, React elements, native handles, timers, credentials or animation objects as game state. Randomness and clocks are injected through contexts where the contract calls for them; never let an untrusted client claim a trusted random capability. Record enough authoritative state/history to restore decisions without rerolling or replaying side effects.

## 3. State, persistence and lifecycle

Follow [`adding-a-game.md`](adding-a-game.md), [`mobile/src/games/session.ts`](../mobile/src/games/session.ts) and the existing module codecs.

- Each local game has a **required versioned snapshot codec**. `decode(unknown)` must return a validated, independently owned canonical snapshot or `null`, not throw, silently accept future versions or fabricate progress. Codec ID equals the app registry ID.
- `useGameSession` participates in shell suspension and saves. Read synchronous current refs, not stale render closures. Turn-based games checkpoint accepted moves and configuration changes immediately; moving games also checkpoint periodically.
- All games/exit suspends and flushes the current module. Reopen restores the last durable state. An abrupt process kill cannot guarantee a final callback.
- Restored computer work and paused moving games require explicit Resume. Foregrounding alone does not resume them. Invalidate stale AI/timer generations on pause, restart, exit and unmount.
- Local sessions, LAN resume state, best scores and other games' progress remain isolated. A LAN match must not overwrite the offline match.
- Chess preserves initial FEN plus accepted moves, not only final FEN. Checkers preserves repetition/history and unfinished forced jumps. New games must identify analogous history-sensitive rules.
- Persistent preferences are not rules: map style, sound/vibration, reminder settings and rule-preset libraries are local. Started matches hold their own rule snapshot.
- Wait for preference hydration before enabling dependent creation controls. A failed read must not overwrite existing storage with defaults; retry must not overwrite edits made after the failure. Handle both rejected Promises and synchronous storage exceptions. Show write errors and allow retry.

**Required interruption cases:** cold hydration; background/foreground; exit/reentry; pending AI; pending defender response; mandatory occupation; partial setup; a failed write; stale command retry; a future schema; and one game resetting while another remains saved.

## 4. Mobile interaction and compact popups

### Surface hierarchy

Use a compact action surface for short decisions. Keep long browsing/configuration surfaces such as Menu, Rules and settings separate. The Capture implementation provides reusable examples, not an excuse to bind every new game to Capture-specific components.

Choose map-first layout by available space, not orientation alone. The shared [`landscape.ts`](../mobile/src/games/capture-globe/landscape.ts) predicate uses overlays below 600dp width and in landscape; portrait tablets at least 600dp wide retain inline panels. The app shell, local screen and LAN screen must agree. Narrow layouts bound the left HUD/map controls and right menu/actions into separate columns, wrap long labels without shrinking 48dp targets, and keep the safe-area container intact. Inline controls must never consume the board's usable height.

[`CaptureActionSheet.tsx`](../mobile/src/games/capture-globe/CaptureActionSheet.tsx) uses a nonmodal right-side panel on suitable landscape layouts and a bottom panel in portrait. It measures its actual safe-area container and panel before reporting geometry. Its header/footer do not shrink away; the body has a safe scrolling fallback. Normal controls retain at least **48dp** targets. Compact means less copy, padding and redundant structure, not tiny buttons or unreadable type.

Platform-specific focus and dismissal belong behind a small adapter such as [`panelPlatform.ts`](../mobile/src/games/capture-globe/panelPlatform.ts): web uses DOM focus and Escape; Android uses native accessibility focus and hardware Back. Never call native-only APIs on web or swallow their errors. Give the topmost surface ownership of dismissal, preserve mandatory-response minimization, remove listeners on unmount, and restore focus without stealing it from deliberate map inspection. Android-only AppState blur/focus subscriptions must also be platform-gated.

The turn notice shows the player/turn information and a large **Okay** button (56dp minimum in this implementation). Okay dismisses the notice only; it is not End turn. Remove explanatory/meta copy from recurring notices. Important game facts, errors and privacy handoffs are not disposable “meta text.”

### Pending defense decisions

The defense flows in [`Screen.tsx`](../mobile/src/games/capture-globe/Screen.tsx) and [`RemoteMatch.tsx`](../mobile/src/multiplayer/RemoteMatch.tsx) are the model for an interruptible, mandatory decision:

- If a defender holds **any** tactical cards, show the same decision surface even if no card is playable and Continue is the only legal action. Prompt availability must not disclose specific card types.
- Minimize/Android Back minimizes the surface and exposes map inspection; it does **not** submit Continue, consume cards, reroll dice or finish the pending battle.
- Keep a visible restore control and preserve selected card drafts. Reopening must not reset a deliberate choice.
- A response error restores visible retry controls even if the surface was minimized. Dismissal must not hide the only route to completing a mandatory action.
- Key the response to the actual pending battle, including successive battles along the same route and clients that skip an intermediate snapshot. Reconnect reconciliation is not necessarily a new battle.
- Hidden hands stay projected to the authorized actor only. Pass-and-play handoff requires explicit Reveal; never make a private hand visible just because the map is inspectable.

### Match creation and network navigation

Use an intent-first chooser shared by Capture, Chess and Checkers: **Play locally**, **Host a game**, **Join a game**. Local means offline computer opponents or people sharing one device; a server/room host is a separate concept. Merely opening an option never starts a server, connects a device, creates a room or replaces a saved match. Local setup drafts survive Back; Cancel leaves the current saved game intact.

On Android, Host first chooses this device's independently running server or an existing Android/Ubuntu server. Join first connects/pairs with a trusted server. Prefer saved-server selection and QR scanning; manual address, certificate identity and one-time pairing fields are a deliberate disclosure. Show which saved server will be connected, and expand editable fields when entering a new one. A **server QR / pairing approval code**, **certificate PIN**, and **room code** serve different purposes and must be labelled separately. Never weaken certificate pinning, comparison-code approval, or room roles to streamline navigation.

Once connected, keep a compact server/player summary and separate **Create room**, **Join or watch**, and **Resume** panels. Room creation owns map/custom-rule/preset choices; the lobby owns seats, computer difficulty, readiness and explicit Start. Keep create controls mounted but hidden from layout/accessibility while changing panels so default-preset hydration does not overwrite an edited draft. Preserve raw room-code drafts between tabs. A lobby identifies its server and the user's room role; Android device-host controls do not imply authority over a remote server or a room. Leave/Stop require their existing explicit actions; Back does neither. Network failures keep retry/reconnect controls available.

Host controls use short, distinct Invite devices, device approval, Play on this host, and Server controls sections. Show the host QR or technical server identity only on request; approval requests remain visible and require exact comparison. Starting the Android server and connecting the hosting player are separate actions. Its native ongoing notification is independent of these UI controls.

The navigation separates **intent, connection, membership and authority**. Use these terms consistently in future games:

| Concept | What it means / what it does not imply |
| --- | --- |
| Play locally | One-device play; no server, pairing or room required. |
| Android device host | Runs the LAN service. Starting it does not connect a player or create/start a room. |
| Trusted server connection | Selects an endpoint and authenticates this device; it does not reserve a player seat. |
| Pairing QR / approval | QR discovers the server; completed approval establishes device trust. Scanning alone is not authorization, a room invitation or permission to play a move. |
| Room / lobby | Organizes participants, rules and readiness. Creating it is not starting the match. |
| Join / watch / resume | Distinct membership/recovery intentions, not three names for creating a match. A spectator does not consume a player slot. |

**Why this structure:** asking the player's goal first removes irrelevant server fields from offline setup. Showing technical detail only at the step where it is needed reduces confusion without hiding a pending approval, error or security decision. Preserve drafts as navigation state, not as accepted game state. An unmounted or hidden panel must not silently reset a choice or retain focus/accessibility exposure. Sources: [`BoardMatchSetup.tsx`](../mobile/src/components/board-games/BoardMatchSetup.tsx), [`LocalNetworkScreen.tsx`](../mobile/src/multiplayer/LocalNetworkScreen.tsx), [`HostPanel.tsx`](../mobile/src/hosting/HostPanel.tsx).

### Text input and Android composition

Keep room-code text exactly as reported by `onChangeText` while editing. Replacing lowercase characters in the controlled `value` on every keystroke can fight the Android keyboard's composing buffer; do not normalize, strip or truncate in that callback. Normalize ASCII case and trim outer whitespace **only when Join/Watch is submitted**, validate the existing four-character / legacy ten-character alphabet, and reject invalid characters or overlong paste rather than silently changing meaning. Disable correction, spelling and autofill for codes. Use the latest raw edit ref for button actions and final native text for keyboard submission; blur/end-editing must not submit or normalize. Pairing comparison input likewise preserves raw characters and approves only an exact match.

React Native component/event tests cover edits, selection-like replacements, repeated events, paste, deletion and submit ordering, but are not physical Android IME certification. Validate real keyboard composition on a device before claiming that evidence. References: [React Native TextInput controlled values and events](https://reactnative.dev/docs/textinput), [Android minimum touch targets](https://developer.android.com/develop/ui/compose/accessibility/api-defaults). Navigation tabs, buttons and inputs remain at least 48dp high even when their explanatory text is compact.

### Hosting and server feedback

During hosted matches, Android host management belongs in the game menu rather than a permanent full-width banner. Keep stop/status controls discoverable and preserve the independent native foreground-service notification. Routine confirmations and synchronization progress do not need toasts. Expected computer-advance revision races may be quiet only after normal authoritative reconciliation; this is not permission to treat a rejected player move as accepted.

Necessary server errors use a small, dismissible, five-second corner notice with tap-for-details and bounded recent history in the menu. Coalesce repeated errors and clean up timers on unmount/scope changes. Connection, pending-command retry and mandatory defense-response controls remain available; a fading toast must never hide the only way to recover. Do not display credentials or weaken transport security to avoid warnings. The notice uses a polite live-region announcement and labelled 48dp open/dismiss controls; its full message remains in history after the transient surface fades. Keep a persistent recovery path for uncertainty rather than increasing toast duration or bringing back a blocking alert.

[`ServerNotice.tsx`](../mobile/src/multiplayer/ServerNotice.tsx) owns presentation; [`packages/multiplayer-client/src/client.ts`](../packages/multiplayer-client/src/client.ts) owns command reconciliation. Receipt classification is in [`protocol/commands.ts`](../packages/multiplayer-client/src/protocol/commands.ts). The quiet race is specifically a rejected `match.computers.advance` with `revision-conflict` and a newer authoritative revision. Pending work remains reconciling until the read confirms it; a failed read remains uncertain/retryable. Do not generalize that exception to player actions, authentication failures or arbitrary rejected requests.

### Camera and controls

Frame the attacking **and** defending territories once when the response begins, accounting for measured panel width/height and safe areas. Use a stable request key, not every rerender. Minimize/restore must not repeatedly steal the camera from someone inspecting the map. Include distant islands/wrap seams in tests. Current helpers are in [`gestures.ts`](../mobile/src/games/capture-globe/gestures.ts) and [`GlobeMap.tsx`](../mobile/src/games/capture-globe/GlobeMap.tsx), including `cameraRightInset`, `cameraBottomInset` and `fitToVisibleArea`.

Capture's contextual territory actions show only legal Deploy/Attack/Fortify shortcuts, with an Actions-menu fallback. A fresh territory tap with exactly one legal Deploy or Attack shortcut goes directly into the existing selection flow: deployment still needs an amount and confirmation; attack source selection highlights targets and a target opens the dice selection. Multiple choices and Fortify retain their contextual menu. Never reuse an old tap after phase, actor or legality changes. Amounts and occupation still require confirmation. Closing occupation leaves the legal action available without reopening it repeatedly. Dice selectors show the legal one/two/three-dice choices; the battle result uses confirmed faces, not invented old receipts. Passive battle feedback is a compact card (400dp maximum width, 22dp dice and a reserved 48dp dismiss target), with route, roll count, aggregate losses and pending occupation/confirmed capture status. Multiple captured territories use a count and history reference rather than a long list; full details remain accessible and in history.

Keep a legal attacking origin selected after a roll, tactical defense response or confirmed occupation, including computer and LAN responses; revalidate it against authoritative action hints and clear it when the turn/owner changes, the attack sequence ends or no legal attack remains. Tapping the selected territory again clears the UI selection, including inspection and fortification, so another origin can be chosen without ending the turn. Explicit deselection must not be undone by a delayed network response. Selection changes never cancel committed battles or bypass mandatory defense/occupation. Selected-territory taps take priority over contextual shortcuts and overlapping history hit targets. Use territory highlights/outlines for action targeting, not additional targeting lines/arrows; geographic sea routes and optional history traces remain independent. See [`selection.ts`](../mobile/src/games/capture-globe/selection.ts) and local/LAN selection regression tests.

Keep selected territory, legal targets, history inspection and follow-turn distinct. Manual pan/zoom pauses following without erasing its intent; an explicit Off or the local player's turn can stop it. View-only clients default to following. Non-active clients inspecting cards or rules must not take focus from another device.

Reference guidance: [Android accessibility defaults](https://developer.android.com/develop/ui/compose/accessibility/api-defaults) and [Material standard/modal bottom-sheet distinctions](https://github.com/material-components/material-components-android/blob/master/docs/components/BottomSheet.md). These inform the design; this React Native app does not use Compose or Android Material widgets as its renderer.

## 5. Sharp map rendering and performance

### Do not magnify a cached low-resolution map

The earlier Android approach scaled a native parent View containing a fit-resolution SVG. `react-native-svg`'s Android rendering path rasterizes to its native view dimensions; enlarging that parent magnified the bitmap. “Vector source” alone therefore did not guarantee sharp zoomed output. Tiny SVG troop art rendered at `size / zoom` under the same scaled parent had the same problem.

The implemented solution in [`GlobeMap.tsx`](../mobile/src/games/capture-globe/GlobeMap.tsx):

1. Keep the root SVG/canvas **viewport sized**, with a matching screen-coordinate `viewBox`.
2. Put the camera's scale/translation matrix on an inner SVG `G`. Project map geometry into this viewport; do not CSS/native-scale the rasterized root.
3. Project anchors to screen coordinates and render badges, labels, troop figures, officers, flags and fortress icons at their final screen dimensions, outside a zoom-scaled ancestor.
4. Keep hit targets and displayed positions in the same coordinate model. On native React Native, touch `pageX/pageY` are React-root-relative: subtract the viewport's `measure` callback `pageX/pageY`, not `measureInWindow` coordinates. Window/status-bar offsets otherwise shift tiny-territory taps onto neighboring land. Test distinct nonzero root/window origins in portrait and landscape; a zero-origin mock hides this bug. Keep onscreen edge targets within the viewport without moving their visible markers. Do not pin offscreen anchors to the edge when panning; a decorative marker must not leave a large invisible tap box covering a neighbor.
5. Convert desired screen-width strokes into map units using inverse total projection scale. Region/territory borders, sea dashes, action routes, history arrows and highlights stay legible rather than growing enormous with zoom.

Do not “fix” this by allocating a canvas whose area grows with zoom squared. The viewport-sized surface bounds memory; vector redraw still has a CPU cost and must be profiled on actual devices. Native SVG antialiasing and physical pixel density still matter. Do not promise arbitrary-zoom FPS based on unit tests.

### Cache geometry, bound decoration

- Derive immutable territory paths, route definitions, region membership and perimeter geometry from stable map objects; memoize derived data instead of rebuilding polygons on every pan.
- [`mapPresentation.ts`](../mobile/src/games/capture-globe/mapPresentation.ts) caches label clearance using a `WeakMap` when not precomputed. Presentation anchors (`labelCenter`) do not replace authoritative geographic centers.
- Troop figures use zoom hysteresis (enter at 2.4, leave below 2.2), avoiding rapid flicker near a threshold. Offscreen figures are culled with a margin; keep the exact numeric army count even when decorative figures do not fit.
- Figure placement checks polygon interiors, concavities and holes, and reserves room for badges, capital markers, commanders and fortresses. Tiny islands fall back to the numeric badge until pieces fit.
- Soldier/cavalry/cannon values are 1/5/10. Large armies use bounded figure groups and multipliers, not one rendered component for every troop. Keep the exact count authoritative.
- Separate immutable geography from changing ownership/count overlays. Avoid expensive recomputation from unrelated local dialogs or preferences; keep stable props and memoization behavior covered by tests.
- Do not put presentation sleeps inside database transactions. AI pacing belongs in the UI/server scheduling boundary, with bounded work and stale-generation cancellation.

### Badges, icons and contrast

[`CaptureArmyBadge.tsx`](../mobile/src/games/capture-globe/CaptureArmyBadge.tsx) and [`armyBadgePresentation.ts`](../mobile/src/games/capture-globe/armyBadgePresentation.ts) use solid player-color backgrounds, a thin black outline and black/white text chosen by relative luminance. Valid opaque hex colors choose the better contrast ratio (at least approximately 4.58:1). Do not assume the fallback for an invalid color establishes contrast.

Overview badges have an actual **18dp visible height** and a single exact troop-count line (11dp type/14dp line box), rather than a nominal size hidden behind a two-line minimum. Normal player P# labels are omitted; neutral/unclaimed retain an inline N/?. Counts such as 127 and 99999 expand horizontally, never abbreviate. Ownership stays in the accessible territory name and selected-territory summary/details. Selection highlights the existing anchor; it does not force a crowded badge to expand.

[`badgeDensity.ts`](../mobile/src/games/capture-globe/badgeDensity.ts) promotes a badge only when all three checks pass: zoom at least 1.8, projected territory-interior clearance exceeding the full badge half-diagonal by 12dp, and at least 16dp separation from neighboring potential-full badge/attached-icon boxes. Once expanded, the lower thresholds are zoom 1.6, interior margin 6dp and neighbor gap 10dp. This hysteresis prevents threshold chatter; tight islands can remain compact at maximum zoom. Neighbor reservations include wide counts, commanders, fortresses and capital markers; full-sized reservations make decisions independent of drawing order. A uniform spatial grid limits neighboring comparisons, cached geometry clearance avoids repeated polygon scans, and memoization excludes camera translation. Nonselected territory names also wait for full badges; selected and ordinary names are suppressed if their two-line box would cover a neighboring count or icon. The selected summary remains available. Leaving the larger-label mode resets the normal-mode promotion gate. Do not move markers or enlarge the map canvas to obtain clearance.

Visible size and input size are separate. Territory hit targets remain at least 48dp; [`badgeHitTarget.ts`](../mobile/src/games/capture-globe/badgeHitTarget.ts) resolves overlapping targets using visible badges, actual land and then nearest enlarged target, rather than sibling paint order. [`badgeTargetLayout.ts`](../mobile/src/games/capture-globe/badgeTargetLayout.ts) clamps the hit rectangle for onscreen anchors while translating badges, halos and icons back to their exact geographic position; the hit resolver uses that same rectangle. Offscreen panned anchors remain unpinned, avoiding phantom edge targets. Full ownership/details remain in the selected territory summary and accessibility labels. The **Larger map labels** preference, or system font scale greater than 1.2, intentionally bypasses compact mode and retains the readable 38dp two-line badge; accessibility takes precedence over density. Screen text itself remains screen-sized, not camera-scaled.

Use explicit line heights and shape-safe padding for the owner and troop-count lines. Wide counts expand into a capsule/wide hexagon rather than shrink or truncate. Do not divide text metrics by camera zoom. Verify selected, neutral/unclaimed and long-count cases in every style.

Capital and commander markers are **icons only on the map**, with full names/details on selection. Capital uses an original-owner-colored pennant; a crossed second occupier flag distinguishes a captured capital. Ownership is not conveyed only by a changed fill. Commander uses a distinct compact officer at low zoom and detailed officer artwork when zoomed in. Fortresses remain a separate icon. All are screen-sized SVGs. See [`CaptureCapitalMarker.tsx`](../mobile/src/games/capture-globe/CaptureCapitalMarker.tsx), [`CaptureCommanderIcon.tsx`](../mobile/src/games/capture-globe/CaptureCommanderIcon.tsx) and the tactical-card artwork.

## 6. Map content, styles and information hierarchy

Capture currently offers Classic Earth (42 territories) and Shattered Reaches v2 (59 territories, ten bonus regions, 84 land links and 23 sea links). Earlier map IDs remain loadable for old matches; never silently reinterpret an old map ID as new geography. See [Earth compatibility](capture-globe-classic-earth.md) and [Shattered provenance](capture-globe-shattered-reaches-v2.md).

Maintain distinct concepts: **territory** is the owned playable unit; **region** is a group with a bonus; an imported generator's “country” is not automatically either. Preserve imported source/provenance and explicit mappings. Use real interior label anchors, unique pronounceable names and meaningful coastal sea routes. Natural, asymmetric geography is intentional; balance is assessed through topology, exposure, bonuses and simulations, not visual symmetry. AI simulation results are not human-play or causal balance proof.

Regions is Capture's initial map view; Owners is an alternate informational view. These are separate from the cosmetic styles:

| Style | Intent |
| --- | --- |
| Classic | Existing baseline appearance/default. |
| Coastal Atlas | Light water, layered soft shorelines and restrained readable land colors. |
| Night Command | Dark water, high-contrast labels, hexagonal counters and strong selection cues. |

[`mapStyleTheme.ts`](../mobile/src/games/capture-globe/mapStyleTheme.ts) centralizes palette/style behavior. [`mapStylePreference.ts`](../mobile/src/games/capture-globe/mapStylePreference.ts) stores the device-local choice, shared across local/LAN/spectator presentations but not sent as a room rule. A style change cannot alter connections, bonuses, authoritative state or other players' screens.

History is a personal overlay, not a reconstructed game state. It uses confirmed, sanitized events, exact recorded dice when present, and bounded retention. Clearing history changes the local watermark, not server events or another player's view. Missing/truncated history must be disclosed rather than guessed.

## 7. Optional rules and presets

The reusable pattern is **opt-in rules captured at game creation**, with a readable in-game active-rules view available to players and spectators. Default standard games and older saves preserve their established behavior. Capabilities reject incompatible peers explicitly instead of silently dropping a selected rule.

Capture-specific implemented examples (full details: [`capture-custom-rules.md`](capture-custom-rules.md)):

- **Classic setup:** choose and persist a random first player; claim one territory with one troop per player in cyclic order; then place remaining initial troops one at a time. Claims count against existing troop allotments. Two-player classic setup claims the whole board, unlike automatic setup's neutral buffer. Capital selection follows troop allocation, then commanders. Setup resignation restrictions prevent fixed-budget dead ends.
- **Commanders:** two initially, placed on different owned territories; separate from troop counts. Add one to highest attack/defense die in their territory. Attacking commander follows conquest; defender's commander is removed when defeated. Optional movement with fortification obeys route/troop/one-commander-per-territory rules. A player with none chooses one replacement at their next turn; eliminated players cannot respawn.
- **Capital Cities:** one fixed original capital, +2 turn reinforcements only while its original owner holds it. Capturing someone else's gives no extra capital bonus. Recapture restores the original owner's bonus. No new victory/elimination rule is implied.
- **Tactical deck:** new games use 65 cards (10 Fortress, 15 Critical Hit, 10 Impervious Defense, 10 Ambush, 10 Reinforce, 10 Forced March). Old 55-card tactical saves retain their versioned deck. Empty starting hands; one tactical card accompanies the normal conquest-based territory-card reward. Distinct types can combine per combat roll, once per type. Fortresses deploy on owned territory, one per territory, and add one to the lowest defense die until conquered. Critical/Impervious set the highest natural attack/defense die to six; commander/fortress bonuses apply afterward. Ambush/Reinforce add two troops to source/defending territory before the roll. Forced March consumes a card for an adjacent friendly move in attack phase, once per turn, leaving one behind and preserving normal end-turn fortification; commander movement is optional under occupancy rules. Used cards recycle through discard; placed fortresses stay out until destroyed; unused eliminated-player tactical cards are discarded.

Pending defender response is real authoritative state, not a local animation pause. Persist it, authorize the defender's command, and ensure repeated/retried requests cannot consume cards twice or reroll. Card conservation includes draw pile, hands, discards and deployed fortresses. A single defense die can receive both commander and fortress bonuses; do not arbitrarily cap it at six.

Named/default presets are local creation-form conveniences: apply a snapshot, tweak for this game, save a new named snapshot, rename/delete, or set an unmodified preset as default. Standard cannot be deleted. Deleting a default falls back to Standard for future games without changing the current form. [`CaptureRulePresets.tsx`](../mobile/src/games/capture-globe/CaptureRulePresets.tsx) and [`captureRulePresetStorage.ts`](../mobile/src/games/capture-globe/captureRulePresetStorage.ts) enforce current limits (20 custom presets; 32-character unique case-insensitive single-line names). Avoid file names differing only by case: a prior component/storage collision passed some tests but failed bundling.

**Deferred idea, not implemented:** Secret Objectives. Do not advertise it as a supported rule or create saved states requiring it.

## 8. Computer players

Computer players submit legal actions through the same engine/authority and use only permitted information. Do not give them opponent hands or let AI search mutate canonical state. Capture has five bounded casual difficulty presets and stable private tendencies, not machine learning or certified Elo ratings. Its simulation randomness is independent from combat randomness. Chess/Checkers use bounded search and complete legal fallbacks.

Keep both node/work and monotonic elapsed-time budgets. Search is cooperative, not hard-preemptive. Invalidate stale work on navigation, restart, background or authoritative revision changes. A complete legal move/turn must survive budget expiration; Checkers chained jumps must not stop at an illegal intermediate choice. Setup, capital/commander placement, tactical defender responses and optional cards need AI policies, not only normal movement.

Chess/Checkers use the shared cooperative scheduler under [`mobile/src/games/board-ai/`](../mobile/src/games/board-ai/). Capture currently uses its own generation-guarded timeout action loop in Screen and candidate/rollout/action budgets in its policy, rather than the shared elapsed-deadline search. Treat combined work-and-time budgets above as a requirement for new search-heavy games, not a claim that Capture already uses that scheduler. Inspect [Capture AI validation](../qa/CAPTURE-AI-STRATEGY-VALIDATION.md). Restored computer matches require explicit Resume. Pacing exists for readability; it is not a substitute for bounded computation or concurrency validation.

## 9. LAN authority, security and hosting

### Shared authority, not peer-to-peer rules

[`server/src/coordinator.ts`](../server/src/coordinator.ts) derives the actor from authenticated membership, checks expected revisions and actor-scoped idempotency receipts, applies rules, validates the resulting state and atomically persists snapshot/events/outcome/receipt before acknowledging. A retry with the same command ID is not permission to apply a different payload or repeat a move. Hosting the server grants no special player authority.

Project canonical state before transport. Spectators do not receive private hands, action permission, lifecycle votes or host succession. Current membership wins over historical seats. The app uses [`packages/multiplayer-client/`](../packages/multiplayer-client/) and explicit supported-game manifests; adding a server adapter does not automatically make a new game playable by old clients.

The current wire protocol is **3**, defined in [`packages/protocol/src/index.ts`](../packages/protocol/src/index.ts). Module/rules/schema versions are separately pinned per match. Capture additionally negotiates bounded request-scoped capability tokens through `supportedCaptureMaps` in [`server/src/map-compatibility.ts`](../server/src/map-compatibility.ts). Despite the historical field name, these include rule tokens as well as map IDs. Capability negotiation is compatibility, **not authorization**. Missing support returns an explicit update-required result; do not silently omit selected rules.

The core interface allows scheduled results, but the current coordinator does **not** support arbitrary scheduled game actions. Do not build a new game around that facility without implementing and testing the authority path. Capture's hosted randomness is protected separately from deterministic offline tests: authoritative settings strip client-provided seeds for server-seeded modules, and trusted random contexts require the cryptographic capability. Never expose the canonical battle RNG/deck to search policies or clients.

### Ubuntu and Android hosts

| Concern | Ubuntu | Android host |
| --- | --- | --- |
| Rules/authorization | Shared server and game modules | Same authority, not a second implementation |
| Database | PostgreSQL, migrations under `server/migrations/` | App-private SQLite; separate versioned schema, WAL, FULL synchronization, foreign keys |
| Runtime/service | Packaged Node runtime, systemd services, graphical Host Setup | Reviewed embedded Node runtime; private nonexported foreground-service process |
| Lifecycle | Explicit setup/start/update/stop with host administration | Explicit start/stop; no boot restart or automatic takeover; Wi-Fi address loss/change stops hosting |
| Client independence | Host can also have a player/viewer device | Hosting device can play or view through the normal client |

Android's [`server/src/sqlite/`](../server/src/sqlite/) adapter maps the shared SQL operations explicitly; unknown SQL fails closed. It uses exclusive transaction leases and host-identity binding. It does not run PostgreSQL migration files. A shared SQL change requires PostgreSQL **and** SQLite regression coverage, not a string substitution assumption. Current PostgreSQL migrations extend through 007; old documents listing fewer migrations are historical.

See [`android-hosting.md`](android-hosting.md), [`mobile/modules/expo-lan-host/README.md`](../mobile/modules/expo-lan-host/README.md) and [`multiplayer/UBUNTU-HOST.md`](multiplayer/UBUNTU-HOST.md).

### Pairing and permissions

- LAN transport requires the verified TLS public-key pin and certificate validity/IP-SAN checks; there is no cleartext or trust-disable fallback. Keep credentials out of URLs, logs and game snapshots.
- Reusable host QR advertises address/port/certificate identity. It is not a bearer credential granting access. Approval pairing compares the six-digit code against the exact pending request, not just a friendly name. Requests expire and completion is bounded/single-use.
- The legacy short-lived secret pairing QR, reusable approval QR and room admission code are separate mechanisms. Do not conflate device trust with room membership or player authority.
- Ubuntu approval/denial and administrative operations retain the applicable administrator authorization. Read-only device/pairing status is not equivalent to approval.
- Android host identity is Keystore-encrypted and persisted before the listener starts. Preserve identity/database association across restarts.
- Android client minimum is API 24; hosting requires API 26+. Camera scanning is optional. Verify the final merged manifest and applicable notification/local-network/foreground-service requirements; do not infer permissions solely from app JSON.
- Cleartext traffic and backups are disallowed in the app configuration; OTA code updates are disabled. Do not add microphone, storage or other unrelated permissions for UI features.
- A foreground React Native modal can remove window focus while the Activity is still resumed. Host-start eligibility must use actual lifecycle state, not `hasWindowFocus` alone. Stale Wi-Fi callbacks must not stop a newer hosting generation.

### Runtime provenance and updates

The Android host runtime is an explicitly reviewed/pinned candidate, not a dependency to download automatically at startup. Default source builds do not enable or download it. The module's build inputs include reviewed runtime/bundle roots and offline hashes/notices. See [`android-host-runtime-provenance.md`](android-host-runtime-provenance.md): the `fogtape/nodejs-mobile 24.22.1-0` fork/tag is unsigned; hashes identify bytes but do not authenticate the publisher or prove a reproducible source-to-binary rebuild. Keep those limits visible when updating it.

Ubuntu installs a package containing candidate runtime assets; **installing the DEB alone does not update the running server**. Reopen Host Setup and run Update host. Start a stopped server and confirm readiness first. Preserve database, credentials, TLS identity and configuration through the supported backup/migration/rollback path. Never suggest uninstalling or deleting data as a routine update fix.

## 10. Testing and release boundaries

### Commands and what they establish

Run from the repository root with the supported Node/npm toolchain; inspect `package.json` and the relevant workspace scripts when this guide ages. Node's allowed range is `>=22.22.0 <25`; the README development baseline is Node 22.22.0.

```sh
npm ci
npm run typecheck
npm run build --workspaces --if-present
node --test tests/*.test.cjs
npm test --workspace mobile
npm run test:server
npm run test:android-host
npm run test:ubuntu-host
npm run check:expo
npm run export:android
npm run export:web
```

`npm test` is the aggregate build/root/Ubuntu/LAN-spike/server/mobile gate, but does not replace every specialized check. Mobile Jest also covers shared game packages. Focus a rule investigation without pretending it is the full suite:

```sh
npm test --workspace mobile -- --runTestsByPath ../packages/game-capture-globe/src/engine.test.ts
npm run test:capture-research
npm run test:capture-browser
npm run test:capture-lifecycle
npm run test:tablet
```

Server integration needs PostgreSQL 16/OpenSSL and a permitted **disposable** private test cluster; `PG16_BIN` can select the appropriate binaries. Never point tests at an existing/shared database. `npm run test:ubuntu-host-admin` and `npm run test:lan-installer` are separate privileged/disposable-host gates, not commands to run indiscriminately on a user's machine. Android-host tests compile and exercise server/SQLite/controller behavior; they do not build an APK.

Native packaging, Gradle lint/tests, signing, permissions, ABI and 16-KiB page-alignment checks are described in [`android-build.md`](android-build.md) and [`android-local-test-release.md`](android-local-test-release.md). JS export success is not a signed native package. Test selection and result reports must distinguish passed, failed, skipped, interrupted and never run.

Browser journeys that freeze timers for deterministic arcade tests must not pass that paused clock into responsive map or AI checks. Use an isolated real-clock context with copied saved data, await actual measured layout, and retain minimum map-space and hit-target assertions. Save failure screenshots and browser errors before closing the failing context; a timeout alone is not a diagnosis. [`capture-globe-smoke.cjs`](../qa/capture-globe-smoke.cjs) demonstrates this separation.

### Regression matrix for board games

- **Rules:** illegal actor/phase/action shape; exact bounds; no mutation on rejection; terminal states; history/repetition; deterministic fixtures; random trust boundaries; every optional-rule combination.
- **Privacy/authority:** player, inactive player, eliminated player, spectator, revoked membership; own versus opposing cards; public event projection; same-command retry and changed-payload rejection; revision conflict.
- **Persistence:** corrupt/future snapshots; legacy defaults; deck conservation/version retention; setup and mandatory decision recovery; independent game saves; stale callback invalidation.
- **UI:** portrait/landscape, narrow/short layouts, safe areas, enlarged text, every popup's Back/Cancel/Okay/confirm semantics, repeated taps, minimization/retry/reconnect, keyboard/focus and accessibility labels. Never weaken an assertion merely to accept a changed layout; update it to the intended behavior.
- **Map:** all styles/maps; fit/minimum/maximum/intermediate zoom; fractional scale and pan; screen-coordinate hit testing; both battle endpoints; offshore islands/seams; selected/highlight/history overlays; giant army labels; one/two-line names; occupied/recaptured capital and neutral owner; detailed figures fitting land.
- **Performance:** measure on representative physical Android devices. Track frame time, input latency, allocation/memory and repeated zoom/pan, not just a single screenshot or desktop render duration. Preserve geometry caching and figure bounds. Check battery/background/Wi-Fi hosting separately.
- **Cross-host:** PostgreSQL and Android SQLite, host restart with pending response, client reconnect, duplicate response, old-client capability rejection, public spectator snapshots.

### Focused interaction regression map

Keep these focused checks alongside the broader matrix; their names are entry points, not a substitute for reading assertions or running the aggregate gates.

| Decision to protect | Source/test starting points |
| --- | --- |
| Intent-first creation, explicit start, saved-game preservation | [`BoardNewGameFlow.test.tsx`](../mobile/src/components/board-games/BoardNewGameFlow.test.tsx), [`Screen.newGame.test.tsx`](../mobile/src/games/capture-globe/Screen.newGame.test.tsx) |
| Host choice, connected panels, draft preservation, Back and reconnect | [`LocalNetworkScreen.flow.test.tsx`](../mobile/src/multiplayer/LocalNetworkScreen.flow.test.tsx), [`LocalNetworkScreen.menus.test.tsx`](../mobile/src/multiplayer/LocalNetworkScreen.menus.test.tsx), [`HostPanel.test.tsx`](../mobile/src/hosting/HostPanel.test.tsx) |
| Raw room-code editing and all submission paths | [`RoomCodeEntry.tsx`](../mobile/src/multiplayer/RoomCodeEntry.tsx), [`RoomCodeEntry.test.tsx`](../mobile/src/multiplayer/RoomCodeEntry.test.tsx) |
| Notice expiry/history, genuine failures and reconciled computer races | [`ServerNotice.test.tsx`](../mobile/src/multiplayer/ServerNotice.test.tsx), [`clientRecovery.test.ts`](../mobile/src/multiplayer/clientRecovery.test.ts) |
| Direct legal actions and compact local/remote results | [`Screen.actions.test.tsx`](../mobile/src/games/capture-globe/Screen.actions.test.tsx), [`Screen.battleMenus.test.tsx`](../mobile/src/games/capture-globe/Screen.battleMenus.test.tsx), [`RemoteMatch.battleMenus.test.tsx`](../mobile/src/multiplayer/RemoteMatch.battleMenus.test.tsx) |
| Actual badge dimensions, density hysteresis, nearby icons and hit overlap | [`CaptureArmyBadge.test.tsx`](../mobile/src/games/capture-globe/CaptureArmyBadge.test.tsx), [`badgeDensity.test.ts`](../mobile/src/games/capture-globe/badgeDensity.test.ts), [`badgeHitTarget.test.ts`](../mobile/src/games/capture-globe/badgeHitTarget.test.ts), [`GlobeMap.compactBadges.test.tsx`](../mobile/src/games/capture-globe/GlobeMap.compactBadges.test.tsx) |

Include same-tick edits followed by submit, native keyboard submit, pasted whitespace/invalid characters, tab changes, background/resume, slow or failed reconciliation, and repeated notices. For density, test zooming both directions, switching larger labels on/off, selected/neutral territories, wide counts and overlapping icon footprints. Test informational scrolling separately from normal short decisions.

**Evidence boundary for the test.10 UI:** code-rendered menu previews and component/event tests are not screenshots or acceptance tests from a physical Android device. Real IME composition, touch feel, small-screen/font-scale layout and rendering performance still require device validation. Do not turn an approximate preview into a claim that a native layout or keyboard is certified.

### Rebuild decision table

| Change | Required delivery |
| --- | --- |
| Documentation only | Review and publish docs under the applicable source/merge authorization; no APK or host rebuild. |
| Client UI/artwork/rendering only | New APK; host can remain unchanged when protocol/rules/authority are unchanged. |
| Shared rules, game module, capability or server behavior | Rebuild affected client and host runtimes; embedded Android host also needs the new bundle. Verify compatibility, do not assume server-only deployment. |
| Wire protocol | Matched reviewed app/server upgrade with deliberate compatibility handling. |
| Native dependency, permission, embedded runtime | Full native rebuild and relevant provenance/device/security review, not just Metro export. |

Modules are bundled; adding a board game is not a downloadable-code feature. Tell users when an APK is required and whether it has actually been built/published. Preserve application ID and signing identity for an update-over install; do not uninstall or clear data. Bump versionCode appropriately. Do not expose signing secrets in source/artifacts.

Before publishing, verify the tested tree, preserve unrelated repository files, build from the intended source and audit artifacts. Verify remote branch/merge/tag and uploaded sizes/checksums before announcing success. Keep source push, PR merge, binary release and user installation as distinct milestones. A local green run is not hosted CI; unavailable status APIs and skipped CI must not be reported as green checks. Physical-device acceptance is a separate result.

## 11. New-board-game checklist

1. **Define the variant.** Specify player counts, local/computer/LAN/spectator modes, hidden information, setup, phases/eligible actors, forced continuations, win/draw/resignation rules, randomness, and whether history is part of legality. Record deliberate deviations in help and tests.
2. **Implement pure rules first.** Use immutable JSON-compatible state, injected randomness and explicit action rejection. Add rule fixtures, invariants and roundtrip tests before UI behavior. Keep canonical rules out of screen components.
3. **Choose contracts deliberately.** Every game needs the app module and session codec. Hosted games also need the shared authoritative module, production server registration, transport capability/catalog support and public/private projections. Do not assume `GameModule` means the same interface in both layers.
4. **Design versioning.** Pin IDs/rules/schema; reject unsupported envelopes. Decide explicit migrations/legacy defaults before changing persisted meaning. Preserve historic map/variant IDs. Do not promise scheduled-action support the coordinator lacks.
5. **Build persistence/lifecycle.** Register with the shell, checkpoint accepted actions, suspend stale work, preserve other games, and require explicit Resume where applicable. Define interrupted setup and mandatory response behavior.
6. **Add AI only through legal interfaces.** Use permitted views, bounded computation, cancellation and a complete fallback. Cover setup, interruptions and every optional rule, not just ordinary turns.
7. **Build viewport-first presentation.** Native board + measured controls, shared 48dp actions, compact common decisions, safe large-text fallback. Minimize only presentation; never silently play a move. Give selected/last/legal/forced states distinct accessible cues.
8. **For a geographic/vector board, reuse principles, not game rules.** Screen-sized root SVG, inner camera transform, screen-space labels/icons/hit targets, inverse-scale strokes, cached immutable paths and bounded decoration. Add geometry/zoom tests before decorative layers.
9. **Integrate local preferences carefully.** Store cosmetic defaults separately from match rules. Snapshot selected rules at creation. Load before enabling dependent controls; preserve choices on failure/retry. No account synchronization unless intentionally implemented.
10. **Integrate LAN end to end.** Authoritative registration, actor derivation, commands/receipts/revision guards, projections, spectator policy, compatibility, PostgreSQL/SQLite and reconnect/resume. Never add a client-only rule that the host cannot validate.
11. **Register and document.** Add registry preview/title/accent/session, help, supported modes, relevant build/package dependencies and tests. No new game-specific shell branches. Add an entry to this guide's source map only when it is a reusable pattern.
12. **Verify and release deliberately.** Run affected checks plus aggregate gates, inspect actual layouts, perform native/device tests where available and disclose gaps. Build matching artifacts, preserve signing/data, verify remote publication, and state clearly what users need to update.

### Reusable UI decision review

Before carrying these patterns into another game, ask:

- **Intent and context:** can a player distinguish offline play, hosting a service, connecting, joining and starting? Does every action identify the selected server, room and role where relevant?
- **Consequence:** is this inspection/navigation, a reversible draft, or an authoritative command? Removing a redundant menu must never remove confirmation for an actual move.
- **Attention:** does this message change a decision or require recovery? Put routine status in a menu; make necessary transient notices inspectable without obscuring the board.
- **Space:** can essential facts and the next action fit without routine scrolling? Reduce redundant copy before shrinking targets. Keep long rules/settings and accessible large-text fallbacks scrollable.
- **Density:** is detail earned by measured free space rather than zoom alone? Preserve exact counts and selected details while hiding decorative or redundant labels; reserve neighbors' space before expanding.
- **Ownership:** is this preference local, a room-creation draft, or an immutable started-match rule snapshot? Changing the view or a saved default must not change another player's rules or screen.
- **Recovery and evidence:** what happens on Back, repeated tap, keyboard composition, reconnect, denial, or interrupted hydration? Which checks are automated, preview-only or physically verified?

## 12. Source map and maintenance

| Area | Starting point |
| --- | --- |
| General game addition | [Adding a game](adding-a-game.md), [`mobile/src/games/types.ts`](../mobile/src/games/types.ts), [`registry.ts`](../mobile/src/games/registry.ts) |
| Rules/module contract | [`packages/game-core/src/index.ts`](../packages/game-core/src/index.ts), [`server/src/modules.ts`](../server/src/modules.ts) |
| Capture rules/projections/AI | [`packages/game-capture-globe/src/`](../packages/game-capture-globe/src/), [custom rules](capture-custom-rules.md) |
| Session lifecycle | [`mobile/src/games/session.ts`](../mobile/src/games/session.ts), [`useGameSession.ts`](../mobile/src/games/useGameSession.ts), [`mobile/src/storage/store.ts`](../mobile/src/storage/store.ts) |
| Compact actions / turn notice | [`CaptureActionSheet.tsx`](../mobile/src/games/capture-globe/CaptureActionSheet.tsx), [`Screen.tsx`](../mobile/src/games/capture-globe/Screen.tsx), [`turnNotice.ts`](../mobile/src/games/capture-globe/turnNotice.ts) |
| Map / camera / styles | [`GlobeMap.tsx`](../mobile/src/games/capture-globe/GlobeMap.tsx), [`gestures.ts`](../mobile/src/games/capture-globe/gestures.ts), [`mapPresentation.ts`](../mobile/src/games/capture-globe/mapPresentation.ts), [`mapStyleTheme.ts`](../mobile/src/games/capture-globe/mapStyleTheme.ts) |
| Multiplayer client/UI | [`packages/multiplayer-client/src/client.ts`](../packages/multiplayer-client/src/client.ts), [`mobile/src/multiplayer/RemoteMatch.tsx`](../mobile/src/multiplayer/RemoteMatch.tsx), [`RemoteCaptureMatch.tsx`](../mobile/src/multiplayer/RemoteCaptureMatch.tsx) |
| Authority/persistence | [`server/src/coordinator.ts`](../server/src/coordinator.ts), [`server/src/database.ts`](../server/src/database.ts), [`server/src/sqlite/`](../server/src/sqlite/) |
| Household hosting | [Ubuntu host](multiplayer/UBUNTU-HOST.md), [Android host](android-hosting.md), [LAN quickstart](multiplayer/QUICKSTART.md) |
| Verification | [Capture QA](capture-globe-qa.md), [`qa/`](../qa/), [`tests/`](../tests/), [Android build](android-build.md) |

When modifying a reusable pattern, update its tests and this guide in the same change. Prefer links to concrete code over copying whole APIs that will drift. Keep release-specific counts, dated security audits and device results in their scoped evidence; do not turn them into permanent guarantees. Secret Objectives remains an idea, not a checkbox in the current product.
