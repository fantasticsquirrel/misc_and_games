# Battleship

Battleship is implemented as the versioned game module `battleship.naval.v1`. The first supported release contains two presets only:

- **Classic:** 10×10 board; carrier 5, battleship 4, cruiser 3, submarine 3, destroyer 2.
- **Quick Fleet:** 7×7 board; battleship 4, cruiser 3, destroyer 2.

Both use rules version `naval-1`: ships may touch, cannot overlap or leave the board, setup is private, the starting player is chosen by trusted game context, shots alternate, repeat shots are rejected, sunk geometry is disclosed only when the final segment is hit, and destroying the complete opposing fleet wins. Resignation ends the match without revealing surviving fleet geometry. Salvo, Sonar and other combinations are not supported and are rejected rather than interpreted.

## Ways to play

Local play supports a computer opponent at five bounded levels and two-player pass-and-play. Private setup drafts and accepted actions are saved immediately. Pass-and-play, backgrounding and cold restore return to an opaque privacy cover; restored computer work waits for an explicit resume.

Local-network play uses the existing paired protocol-3 host on Ubuntu/PostgreSQL or the embedded Android/SQLite host. The host is authoritative for revisions, actors, legal actions, receipts and projections. Each player receives only their own fleet, while spectators receive no fleet geometry. Setup selection and shot selection remain local drafts until **Ready** or **Confirm** is chosen.

The network client validates the exact Battleship module/rules/schema/capability manifest and the complete projected position before rendering. A device writes each pending command envelope to app-private recovery storage before sending it. The journal contains no credential or session token, is scoped to the verified server identity, certificate pin and player, and restores as an uncertain request that requires exact receipt-safe retry. Browser previews use memory-only recovery and do not claim process-death durability.

## Compatibility and recovery

Saved local games use session version 1 and retain their preset/rules snapshot. Unknown or future saves are preserved behind recovery guidance instead of being rewritten. Older clients or hosts that do not advertise the exact Battleship manifest cannot open or create these matches. Removing Battleship support from a host does not make existing Battleship matches readable, so rollback should retain deserialization compatibility.

The integration adds no game-specific database migration: canonical state, projected events and idempotent receipts use the existing generic PostgreSQL and SQLite records. Both packaged host manifests include the Battleship module.

Implementation and qualification evidence is tracked in [battleship-implementation-evidence.md](battleship-implementation-evidence.md). The explicit-preview, compact dual-board, shot-history and traced-art follow-up is recorded separately in [battleship-art-placement-evidence.md](battleship-art-placement-evidence.md), including its retained failure evidence and responsive-size boundary. The network watcher landscape lease, equal public-board layout, privacy matrix and native-evidence limits are in [battleship-watcher-evidence.md](battleship-watcher-evidence.md). Physical Android touch, TalkBack, IME, app-switcher privacy, intended-LAN hardware, signing and deployment remain separate release gates; source and browser tests do not substitute for them.
