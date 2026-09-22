# Chess and Checkers Implementation Plan

> **For Hermes:** Use subagent-driven-development skill to implement this plan task-by-task.

**Goal:** Add playable offline Chess and American Checkers to Little Game Hub as independent, tested native game modules.

**Architecture:** Keep the existing registry-driven Expo shell. Each game owns a pure immutable rules adapter/engine, native screen, preview and tests under `mobile/src/games/<id>/`. Share only the eight-by-eight board presentation, compact controls and modal framing; chess and checkers must not depend on each other's rules. Use the headless `chess.js` library rather than inventing a chess legality engine.

**Tech Stack:** Existing Expo SDK 56, React Native 0.85, React 19.2, TypeScript, Jest/RNTL, Node 22.22.0 and Playwright. Pin `chess.js` 1.4.0 (BSD-2-Clause) in the mobile workspace and root lockfile.

---

## Baseline, scope and document ownership

- Baseline: `origin/main` at `6c764ad`, four existing games; no open PRs at discovery. The original checkout is on an unrelated Polygon Panic branch and remains untouched.
- Coordinator: `/opt/misc_and_games-board-games`, branch `feat/chess-and-checkers`.
- This is the active checklist for this addition. `docs/implementation-plan.md` is the original hub foundation reference; the Polygon Panic trackers retain their separate scope. No duplicate chess/checkers plan existed and no unrelated planning documents will be deleted.
- The library remains registry-driven, without game-ID conditionals in `App.tsx`. Add optional `description` and `showBest` metadata so non-score games can say “2 players · Same device” without a meaningless “Best 0”. Existing game cards retain their current score display.
- Deliver source, a PR, green CI, Android JavaScript export and browser evidence. Do not merge main, upload a release, change signing/version identity, or publish an Android APK without separate authorization. A web preview is not installed-device proof.

## Player contract and decisions

### Common behavior

- Two people play alternately on the same device. No AI, accounts, online rooms, timers, clocks, network calls, analytics or new permissions.
- Tap/click a piece, then a highlighted destination. Selection and legal destinations use outlines/dots as well as color; squares have accessible coordinate and piece names. Native accessibility activation and web keyboard activation use ordinary semantic controls, not a drag-only surface.
- Show whose turn it is, forced actions/check, and a clear final result. No further moves after a result; undo and restart remain available.
- Undo restores the preceding turn: one chess move; the entire checkers capture sequence, including a partially completed sequence.
- Flip rotates presentation only, never ownership, coordinates, rules, turn or history. Do not automatically rotate between players.
- New game opens a confirmation with safe Cancel; confirming resets only this mounted game. How to play opens a dismissible, safe-area-aware modal. Dialogs can scroll; gameplay cannot.
- These boards are session-only: retained while mounted/backgrounded, reset after returning to the library or relaunching. Say this in help and README; do not silently reuse 2048 persistence or modify existing saved scores/progress.
- AppState background has no automatic moves to pause. Shell Android Back/All games exits normally; modal Back closes that modal first. No timers or listeners may survive unmount.
- Preserve the no-banner header and All games position. Toolbar targets >=48dp; board squares scale to the available space (smaller than 48dp on compact phones/short landscape, explicitly not a tablet-size target claim).

### Chess rules

- Standard initial position, White first, all piece moves/captures, blocked paths and king safety.
- Both castling directions with attack/rights/path checks, en passant with immediate-turn lifetime, and explicit Queen/Rook/Bishop/Knight promotion choice. Cancel promotion leaves the board unchanged.
- Check and checkmate, stalemate, insufficient material, threefold repetition and fifty-move draw detection.
- Casual automatic-draw convention: end at threefold repetition or fifty moves rather than exposing tournament claim/arbitration machinery. Explain this in help; this is not a full FIDE tournament interface.
- Preserve initial FEN plus accepted move history so repetition and undo are correct. A FEN-only snapshot loses repetition history and is unacceptable.

### Checkers rules

- American checkers / English draughts, 8×8, 12 Black and 12 Red men on dark squares. Black begins from the bottom, moving toward the top; Red moves toward the bottom.
- Men move and capture diagonally forward only. Kings move one diagonal square and capture adjacent enemies forwards/backwards; no flying kings.
- Any available jump is mandatory. If multiple captures exist, the player chooses (no longest-sequence requirement). After a jump the same piece must finish any further captures.
- Reaching the far row crowns a king and ends the turn, even when a newly crowned king could capture backward.
- Removing all opposing pieces or leaving the opponent with no legal move wins.
- Automatic draws on a third repeated completed-turn position or 40 moves by each player (80 completed turns) with no capture/man advance. Reset the no-progress counter after a capture or a man's move. Count repetitions only at turn boundaries, not mid-jump.

## References

- [chess.js official documentation](https://jhlywa.github.io/chess.js/) and [source/license](https://github.com/jhlywa/chess.js/), consulted 2026-09-22. Library is a headless legality implementation, not an AI or UI dependency.
- [English draughts rule summary](https://draughtsonline.com/rules) and [American Checkers reference](https://trevorldavis.com/piecepackr/share/rules/american_checkers_pamphlet.pdf). The named variant and promotion-turn boundary are intentional.
- Existing contracts: `docs/adding-a-game.md`, `mobile/src/games/types.ts`, `mobile/src/components/ui.tsx` and `.github/workflows/ci.yml`.

## Shared implementation contracts

### Chess engine (`mobile/src/games/chess/engine.ts`)

```ts
export type ChessMove = { from: string; to: string; promotion?: 'q'|'r'|'b'|'n' };
export type ChessState = { initialFen: string; moves: readonly ChessMove[] };
export function createChess(fen?: string): ChessState;
export function analyzeChess(state: ChessState): {
  board: ({square: string; type: 'p'|'n'|'b'|'r'|'q'|'k'; color: 'w'|'b'} | null)[];
  turn: 'w'|'b'; inCheck: boolean;
  status: 'playing'|'checkmate'|'stalemate'|'draw-material'|'draw-repetition'|'draw-fifty';
  legalMoves: ChessMove[]; lastMove: string | null;
};
export function moveChess(state: ChessState, move: ChessMove): ChessState;
export function undoChess(state: ChessState): ChessState;
```

Board order a8..h8 through a1..h1. Illegal, incomplete promotion or terminal moves return the original state. No mutable library instance escapes the module. Undo at the initial state returns the original state.

### Checkers engine (`mobile/src/games/checkers/engine.ts`)

Export `CheckersColor = 'black'|'red'`, `CheckersPiece = {color: CheckersColor; king: boolean}`, `CheckersMove = {from: number; to: number; capture: number|null}` and typed `CheckersState` with `board`, `turn`, `forcedFrom`, `status` plus history/draw metadata. Board indexes 0..63 have the same a8..h1 order. Status is `playing|black-wins|red-wins|draw-repetition|draw-no-progress`.

```ts
export function createCheckers(): CheckersState;
export function legalCheckersMoves(state: CheckersState): CheckersMove[];
export function moveCheckers(state: CheckersState, from: number, to: number): CheckersState;
export function undoCheckers(state: CheckersState): CheckersState;
```

Illegal/terminal moves return the original state. History records a pre-turn position once, never once per jump. Selection of another piece cannot evade a forced continuation. All returned state transitions preserve prior boards, pieces, history and counters unchanged.

### Shared native presentation (`mobile/src/components/board-games/`)

- `Board.tsx`: `BoardCell {id: string; label: string; content?: React.ReactNode; dark: boolean; selected?: boolean; legal?: boolean; disabled?: boolean}`. `Board` props `{gameId:string; size:number; cells:readonly BoardCell[]; flipped:boolean; onPress:(id:string)=>void}`. Test IDs `${gameId}-board` and `${gameId}-square-${id}`. Flip reverses rendering order, not IDs. Each square is an accessible button with explicit disabled/selected state. Decorative contents hidden from duplicate screen-reader discovery.
- `BoardGameLayout.tsx`: `{title:string; status:string; board:(size:number)=>React.ReactNode; canUndo:boolean; onUndo:()=>void; onFlip:()=>void; onNew:()=>void; onHelp:()=>void}`. Uses measured `GameStage`, status test ID `board-game-status` with polite live announcements, two compact rows of Undo/Flip board and New game/How to play. No gameplay ScrollView.
- `BoardGameDialog.tsx`: `{title:string; onClose:()=>void; children:React.ReactNode}`. Native Modal, safe-area frame, scrollable content, visible Close button and native `onRequestClose`; no global App Back override.

## Tasks and acceptance gates

Each test/implementation/check/commit step is a small checkpoint. Record RED before producing the corresponding production behavior. Engine lanes may run independently in separate worktrees; the coordinator owns shared components, dependency/lockfile, docs, registration and QA. No parallel edits to those files.

### Task 1: Plan and dependency foundation

**Files:** this plan, `mobile/package.json`, `package-lock.json`.

1. Record scope, variant choices, APIs, proof boundaries and original repository state here.
2. Verify the actual published dependency version/license, install exact `chess.js@1.4.0` in the mobile workspace and preserve one lockfile.
3. Commit the plan/dependency foundation, then create isolated engine worktrees from that exact commit.

- [ ] Foundation committed; existing checkout preserved.

### Task 2: Chess initial position and ordinary legality

**Files:** create `mobile/src/games/chess/engine.test.ts` and `engine.ts`.

1. Write failing tests for 32 pieces, White first, 20 legal opening moves, legal e2-e4, rejected e2-e5, blocked bishop, wrong-side move and immutability.
2. Run `cd mobile && npx jest --runInBand src/games/chess/engine.test.ts`; record expected missing engine/behavior failure.
3. Implement the immutable replay-based adapter; no chess implementation in UI.
4. Rerun the same command to GREEN; commit the verified checkpoint.

### Task 3: Chess special rules, results and undo

**Files:** chess engine and its adjacent tests.

1. Add failing cases for both castlings, castling through check/lost rights, en passant expiry, pinned piece/king safety, all four promotions with missing choice rejected, Fool's Mate, stalemate, insufficient material, repetition, fifty-move rule and undo from terminal states.
2. Run focused RED; implement minimal adapter/result handling, preserving replay history.
3. Run focused GREEN and typecheck; commit.

- [ ] Chess engine ordinary/special/endgame/undo tests pass.

### Task 4: Checkers setup and normal moves

**Files:** create `mobile/src/games/checkers/engine.test.ts` and `engine.ts`.

1. Write failing tests for 12 pieces per side, only dark squares, Black first, forward steps, rejected backward/man/light-square/occupied/out-of-range/wrong-side moves and immutable state.
2. Run `cd mobile && npx jest --runInBand src/games/checkers/engine.test.ts` to RED.
3. Implement minimum pure rules; rerun GREEN and commit.

### Task 5: Checkers captures, kings, results and whole-turn undo

**Files:** checkers engine and adjacent tests.

1. Add RED tests for global forced capture, optional capture branches, same-piece multi-jump lock, partial/complete chain undo, forward-only men, backward kings, no flying kings, crowning ending capture turn, blocked/empty opponent win, terminal lockout, repetition and 80-turn no-progress draw/reset.
2. Implement each bounded behavior after its RED signal; assert deep immutability on captures/counters/history.
3. Run focused GREEN and typecheck; commit.

- [ ] Checkers engine variant/chain/terminal/draw/undo tests pass.

### Task 6: Shared board and compact controls

**Files:** create `mobile/src/components/board-games/Board.tsx`, `BoardGameLayout.tsx`, `BoardGameDialog.tsx`, `board-games.test.tsx`.

1. Write failing native tests for 64 semantic cells, coordinate-preserving flip, press forwarding, disabled/selected states, non-color hint markers, toolbar callbacks/disabled undo, modal close/native Back and no gameplay scrolling.
2. Run `cd mobile && npx jest --runInBand src/components/board-games/board-games.test.tsx` to RED.
3. Implement neutral components consuming the contract above. Use native View/Text/Pressable; no DOM-only chessboard package, remote fonts or art.
4. Rerun GREEN; commit foundation before screen integration.

- [ ] Shared native board, controls and dialogs tested.

### Task 7: Playable Chess screen

**Files:** create `mobile/src/games/chess/Screen.tsx` and `Screen.test.tsx`.

1. RED render tests: initial turn, tap-select/move, legal hints, illegal tap no move, undo, flip preserving position, restart Cancel/confirm, help, explicit promotion choice/Cancel, checkmate lockout and no storage writes.
2. Implement default `ChessScreen(GameProps)` and `PreviewChess`, using the pure adapter and shared components. Use recognizable locally rendered pieces with meaningful names.
3. Keep engine fixtures in tests via mocking only initial setup; no production browser state injection or fixture APIs.
4. Focused GREEN plus engine tests; commit.

- [ ] Chess player flows and native screen tests pass.

### Task 8: Playable Checkers screen

**Files:** create `mobile/src/games/checkers/Screen.tsx` and `Screen.test.tsx`.

1. RED render tests: select/move, mandatory-jump guidance, continuing same piece, king identity, blocked/endgame lockout, partial-chain undo, flip, restart Cancel/confirm, help and no storage writes.
2. Implement default `CheckersScreen(GameProps)` and `PreviewCheckers`. Clearly distinguish Black/Red pieces and kings using shape/border/crown markers as well as color.
3. Focused GREEN plus engine tests; commit.

- [ ] Checkers player flows and native screen tests pass.

### Task 9: Registry and library integration

**Files:** `mobile/src/games/registry.ts`, `types.ts`, `mobile/src/App.tsx`, `App.test.tsx`, `README.md`, `docs/adding-a-game.md`, `docs/privacy.md`.

1. RED the existing registry assertion to six exact unique IDs; add both hub→game→hub journeys, no fake best-score UI for board games, session reset and preservation of legacy store data.
2. Add the two registry entries and generic optional library metadata only. No new routing switch or hardcoded chess/checkers branch in App.
3. Update user instructions, module structure and dependency/license notice; link this tracker.
4. Rerun App/shared/board-game tests and typecheck; commit.

- [ ] Both games discoverable; existing scores/saves untouched; documentation updated.

### Task 10: Repeatable browser QA and full regression

**Files:** create `qa/board-games-smoke.cjs`; integrate in `qa/tablet-smoke.cjs` so existing CI executes it.

1. Add real tap/click chess opening and Fool's Mate, undo/result reset, flip, help/restart journeys and checkers opening/capture/undo across existing eight viewports. No engine calls or injected browser gameplay state.
2. Use touch-capable contexts for actual touch activation, keyboard activation for semantic controls, snapshots of local save before/after, console/page/HTTP error capture and no-scroll/visible-square/action geometry checks.
3. Append each viewport result to evidence JSON, then count/dedupe programmatically. Screenshots at tablet landscape, portrait, phone and short landscape for both games. Inspect actual images before acceptance.
4. Run the same frozen-revision CI sequence: `npm ci`, `npm run typecheck`, `npm test`, `npm run check:expo`, `npm run export:android`, `npm run export:web`, `npm run test:tablet`. Run dependency audit separately and distinguish pre-existing advisories.

- [ ] Full source/type/Expo/export gates pass.
- [ ] All existing and new browser journeys pass; screenshots inspected; temp servers stopped.
- [ ] Exact-revision specification review PASS, followed by quality review APPROVED. Findings require RED regressions and fresh affected gates/review.

### Task 11: PR and final handoff

1. Reconcile this tracker and README with actual proof, leaving unperformed native/release gates visibly pending.
2. Check `git diff --check`, explicit staged paths and no runtime artifacts. Push only the feature branch; create PR with plan link, scope, tests and proof limitations.
3. Read the PR back, wait for exact-head CI and report link/results with the detailed plan attached or linked. Do not merge main.

- [ ] PR opened and exact-head CI verified green.

## Explicitly separate release / device follow-up (not part of this source PR)

- [ ] User authorizes merge to main.
- [ ] User authorizes version/signing/release build and distribution of updated Android app.
- [ ] New signed APK/AAB is produced and identity/certificate/source provenance verified.
- [ ] Installed Android tablet/phone journeys verify touch, TalkBack focus, hardware Back, background/foreground, orientations and safe areas.

## Evidence ledger

Implementation results, commit identities, test commands and browser artifact paths will be recorded here as they are actually verified. No checklist is a substitute for tool output.
