# Privacy and dependency notes

The standalone Android app requires no account or internet service. It has no advertising, analytics, purchases, remote game code, cloud synchronization, online multiplayer, or user-generated content. Chess and Checkers support two people sharing the same device or a fully offline computer opponent with five difficulty levels. Search runs locally in bounded cooperative slices; no position, move or difficulty is sent to any service. Their boards and opponent settings stay in memory only until returning to the library or closing the app. Original artwork is bundled locally. Expo OTA updates are disabled.

AsyncStorage stores a versioned 2048 board, its score/continuation state, game best scores, Polygon Panic settings, and Polygon Panic Campaign progress: collected in-game credits, highest unlocked level, unlocked/equipped permanent attacks, and technology ranks. Credits are fictional gameplay currency only; no payment information or purchases are stored. Snake runs are not resumed after returning to the game library or restarting the app. A rejected or malformed save falls back to a fresh in-memory state with a visible warning. Writes are serialized; hydration completes before gameplay mounts. Clear Android app storage or uninstall to remove local progress. Android automatic backup is disabled in app configuration; operating-system/device-management backup policies are outside the app’s control.

The web export is a development preview served over HTTP locally. It stores equivalent test/game data in that browser’s localStorage. It is not packaged as an offline PWA.

Chess legality uses the locally bundled `chess.js` 1.4.0 library (BSD-2-Clause). It has no AI service or network dependency. Checkers uses an independent in-house pure engine. See `THIRD_PARTY_NOTICES.md`; include this notice with any binary distribution.

## Initial dependency audit

The SDK 56 lockfile reports 10 moderate dependency entries and no high/critical entries. These trace to one advisory, [GHSA-w5hq-g745-h8pq](https://github.com/advisories/GHSA-w5hq-g745-h8pq), for `uuid` buffer bounds in v3/v5/v6 APIs. `npm explain uuid` places `uuid@7.0.3` under `xcode@3.0.1` in Expo’s native-project tooling. The game engines and screens do not import it. This is a tooling-chain exposure, not ten independently identified game runtime vulnerabilities.

Do not use `npm audit fix --force`: the suggested fix in this audit was a downgrade to Expo 46 and would break the verified SDK alignment. Track an SDK-supported upstream fix and re-run the complete native/browser gates after changing the lockfile. This note is not a clean-audit claim.
