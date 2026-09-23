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

## Current frontier: durable games and board feedback

**Latest user direction supersedes the original session-only board lifetime below.** All six registered modules must save their active game when returning to All games or closing/backgrounding the app, and restore it on reopening. Chess and Checkers also need last-move highlights and winner banners across the board; Checkers must expose forced jumps before selection and during a capture chain. No player Undo is reintroduced.

### Verified predecessor, not the pending delivery

The computer-reply deadline correction is committed/pushed at `7e9663df28caff9197f4d1d86edbbfa9ebebbf4b`. Source SPEC/QUALITY passed the 121-file digest `81871591843d3da3cdaf890b814bcbe63a7a0a64ceacbbfd2521752c196e67c0`; clean local gates and exact-head CI [35789109794](https://github.com/fantasticsquirrel/misc_and_games/actions/runs/35789109794) passed 929 Jest/17 Node tests, 160 AI cases across eight layouts and 16 pass-and-play journeys. Expert d3 fell from 43.795s to 1.518s in the same no-JIT/delayed-slice host probe, not device proof. The `0.1.13`/14 EAS build `d2e569db-12ce-4418-8455-ede6b74aaa73` was canceled after this scope change (exact provider readback `CANCELED`); never distribute that latency-only candidate as the combined delivery. Preserve its deadline fix.

### Implementation and acceptance checklist

**Release authorization:** The owner has now explicitly approved merging PR #12 and delivering a new signed internal APK. This supersedes the earlier no-merge hold, but not the exact-candidate review, CI or artifact-verification gates. App-store publication remains out of scope. The checklist below records the pre-release frontier; immutable final review/CI/build evidence is attached to PR #12 so recording a release SHA does not change that release's source identity.

**Campaign crash-window correction:** The pre-correction 152-file candidate completed its full local gate (1,126 Jest tests, typecheck, Expo checks, Android/web exports and eight browser layouts), but those tests missed an inconsistent bank/world write. A clock-controlled browser reproduction captured the save 48ms after play: credits increased from 40 to 47 while the collected drop remained in the saved world; cold restore paid it again (54). No pause, exit or 500ms checkpoint preceded the captured save. Release admission remains pending until a regression-backed coherent-save fix and revision-fresh verification pass.

- [x] Campaign bank/world implementation and focused regressions: one validated store update publishes/persists the matching world and bank; the screen banks only accepted state. RED reproduced stale collected drops with and without an in-flight write and partial banking after rejection. Parent verification passed 94 tests across six Campaign/session/store suites plus typecheck, including pre-checkpoint cold restore, queued writes, reentrant retry, rejected saves/recovery, spending, reset and debug isolation. Independent review and revision-fresh broader/browser gates remain release-admission work; their immutable evidence is recorded outside this source tree.

- [x] P1 Contract and store: module-owned versioned snapshot codecs; a shared lifecycle/checkpoint hook and shell registration; migrate v4 saves additively without resetting bests, 2048, settings or Campaign. Invalid/unknown individual sessions must not erase unrelated saves. Clone snapshots, deduplicate/coalesce bounded writes, flush on exit and expose failures/retry.
- [x] P2 Source integration: persist/resume 2048, Snake (all modes/pace), Breakout (all modes), Polygon Panic (Arcade/Campaign active run), Chess and Checkers (mode/level/side/orientation, rules history and partial forced captures). Every module declares its codec in the registry; no game-ID branches in the shell. Debug sandbox remains non-persistent and cannot overwrite the normal Polygon Panic run. Coordinator reconciliation at HEAD `10aa0b7` plus the existing uncommitted integration diff passed 211 tests in 19 focused suites, typecheck and whitespace checks; this is not final candidate/release approval.
- [ ] P3 Lifecycle: save accepted board/2048 actions immediately; checkpoint moving games during play plus on pause/background/navigation/unmount. All games/hardware Back suspends and flushes before unmount. Cold restore of moving games and computer turns requires explicit Resume; no input ownership, dialogs, animations, old timers or searches survive. An abrupt OS kill can only restore the latest durable checkpoint; never promise an exit callback always runs.
- [ ] P4 Board feedback: from/to last-move outlines and accessible labels through flip, reset, AI, reload, captures/castling/promotion; Checkers latest full turn/partial capture path distinguished from selection and legal moves. Accessible, non-intercepting winner banner across board after terminal win; no false win banner for a draw. Forced-capture origin and destinations visible before tap and on each mandatory continuation, only when the human can act.
- [ ] P5 Proof: RED/GREEN store migration/ordering/error tests, module codec and cold-restore tests, App exit/reentry and independent cold-store hydration for every registered module. Browser real navigation/reload/background/safe pause plus last-move/winner/forced-jump screenshots; keep the complete AI/no-Undo matrix and deadline gate.
- [ ] P6 Admission/delivery: independent SPEC then QUALITY review of exact integrated candidate, clean full CI-equivalent gate, exact-head CI, authorized PR #12 merge and main CI, uniquely versioned signed internal APK with provenance/signature/package readback. No store publication. Update PR and this tracker from actual evidence.
- [ ] Native device/emulator installation, force-close/resume, responsiveness, TalkBack, large text and orientation. No connected device/KVM is available; browser/source/static APK proof does not close this environment gate.

### Shared contract and lane ownership

`mobile/src/games/session.ts` defines `StoredGameSession { version: number; state: unknown }`, `GameSessionCodec<T> { id: string; version: number; decode(value: unknown): T | null }`, `SessionParticipant { suspendAndSave(): void }`, `SessionRegistrar` and a defensive `readSavedGame(sessions, codec)` helper. Decoders return canonical deep-owned JSON state and reject invalid shapes/rules. Each game owns `session.ts` and codec tests. The store supplies `saveSession(codec, value)` and v5 `sessions`; the shared `useGameSession` hook takes `{ store, codec, getSnapshot, suspend, registerSession?, enabled? }`, returning `checkpoint()`. It reads current refs, captures lifecycle/unmount and periodic moving-game checkpoints, and registers `suspendAndSave` for shell exit. Screens initialize lazily with `readSavedGame(data.sessions, codec)`; restored real-time play/AI stays paused. Hook checkpoint can be called synchronously after accepted actions. Options/settings used by snapshots require synchronous current refs too.

1. Coordinator: contract/tests first; tracker, pure board snapshot adapters, integration, all-module browser QA, final admission/release.
2. Isolated core lane: store migration/coalescing, lifecycle hook, GameProps/shell integration and core tests only.
3. Isolated board-feedback lane: shared Board/banner presentation and both board screens/tests; no persistence/storage/schema edits. Merge before board persistence screen integration.
4. Isolated arcade-codec lane: strict pure snapshot codecs/tests for 2048/Snake/Breakout/Polygon Panic only; no shared storage or screen edits. Screen integration follows committed core hook.

Run focused tests with `npx jest --config mobile/jest.config.cjs --runInBand <exact files>`; record expected feature RED before production changes. Bootstrap each isolated worktree with its lockfile; no copied dependencies, production services, credentials, provider operations, full suites or exports from child lanes. Each lane commits bounded changes and reports SHA/evidence; coordinator reads source, integrates sequentially and runs one heavy final gate at a time.

The existing foundation and Polygon Panic planning documents retain separate historical/domain scope; this remains the single active tracker for these PR #12 follow-ups. Historical verification below is not evidence for the new session schema or feedback UI.

## Player contract and decisions

The initial pass-and-play source is complete at `b39ef1c` in PR #12. The user subsequently requested offline AI opponents with **five difficulty levels for both games**, retaining pass-and-play. The extension checklist below is now the active delivery scope; prior source/CI evidence proves the initial slice, not the pending AI extension. Latest user direction: “Continue, but disable the turn undo feature.” This removes player undo in both modes; historical undo implementation/evidence below is superseded, not a current product requirement.

### Common behavior

- Two people play alternately on the same device, or one person plays a local computer opponent. No accounts, online rooms, game clocks, network calls, analytics or new permissions. AI work is bounded and cooperatively scheduled, never an external AI service.
- Tap/click a piece, then a highlighted destination. Selection and legal destinations use outlines/dots as well as color; squares have accessible coordinate and piece names. Native accessibility activation and web keyboard activation use ordinary semantic controls, not a drag-only surface.
- Show whose turn it is, forced actions/check, and a clear final result. No further moves after a result; a confirmed New game remains available.
- Turn undo is unavailable in both pass-and-play and computer modes, including partial capture chains, promotions and terminal results. No Undo control, shortcut, screen callback or human-turn checkpoint remains. Internal engine history/search unwind is preserved.
- Flip rotates presentation only, never ownership, coordinates, rules, turn or history. Do not automatically rotate between players.
- New game opens a confirmation with safe Cancel; confirming resets only this mounted game. How to play opens a dismissible, safe-area-aware modal. Dialogs can scroll; gameplay cannot.
- All games saves the current board instead of resetting it; reopening restores the same game, configuration, orientation and rules history. App background/close also checkpoints. Cold-restored computer turns wait for explicit Resume computer. Confirmed New game is the only destructive board reset; this supersedes the original session-only policy and must be reflected in help and README.
- Pass-and-play has no automatic moves. Computer search is cancelled on background and waits for explicit Resume computer after foregrounding. Shell Android Back/All games exits normally; modal Back closes that modal first. No search, timers or listeners may survive unmount.
- Preserve the no-banner header and All games position. Toolbar targets >=48dp; board squares scale to the available space (smaller than 48dp on compact phones/short landscape, explicitly not a tablet-size target claim).

### Chess rules

- Standard initial position, White first, all piece moves/captures, blocked paths and king safety.
- Both castling directions with attack/rights/path checks, en passant with immediate-turn lifetime, and explicit Queen/Rook/Bishop/Knight promotion choice. Cancel promotion leaves the board unchanged.
- Check and checkmate, stalemate, insufficient material, threefold repetition and fifty-move draw detection.
- Casual automatic-draw convention: end at threefold repetition or fifty moves rather than exposing tournament claim/arbitration machinery. Explain this in help; this is not a full FIDE tournament interface.
- Preserve initial FEN plus accepted move history so repetition remains correct; internal engine undo is not a player action. A FEN-only snapshot loses repetition history and is unacceptable.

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
- `BoardGameLayout.tsx`: `{title:string; status:string; board:(size:number)=>React.ReactNode; onFlip:()=>void; onNew:()=>void; onHelp:()=>void; onResume?:()=>void}`. Uses measured `GameStage`, status test ID `board-game-status` with polite live announcements, two compact rows of optional Resume computer/Flip board and New game/How to play. No gameplay ScrollView.
- `BoardGameDialog.tsx`: `{title:string; onClose:()=>void; children:React.ReactNode}`. Native Modal, safe-area frame, scrollable content, visible Close button and native `onRequestClose`; no global App Back override.

## Tasks and acceptance gates

Each test/implementation/check/commit step is a small checkpoint. Record RED before producing the corresponding production behavior. Engine lanes may run independently in separate worktrees; the coordinator owns shared components, dependency/lockfile, docs, registration and QA. No parallel edits to those files.

### Task 1: Plan and dependency foundation

**Files:** this plan, `mobile/package.json`, `package-lock.json`.

1. Record scope, variant choices, APIs, proof boundaries and original repository state here.
2. Verify the actual published dependency version/license, install exact `chess.js@1.4.0` in the mobile workspace and preserve one lockfile.
3. Commit the plan/dependency foundation, then create isolated engine worktrees from that exact commit.

- [x] Foundation committed (`8122eb9`); existing checkout preserved.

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

- [x] Chess engine ordinary/special/endgame/undo tests pass (81 at `ec22b92`, integrated as `9474908`).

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

- [x] Checkers engine variant/chain/terminal/draw/undo tests pass (70 at `f978acf`, integrated as `6ea9560`; spec PASS and quality APPROVED).

### Task 6: Shared board and compact controls

**Files:** create `mobile/src/components/board-games/Board.tsx`, `BoardGameLayout.tsx`, `BoardGameDialog.tsx`, `board-games.test.tsx`.

1. Write failing native tests for 64 semantic cells, coordinate-preserving flip, press forwarding, disabled/selected states, non-color hint markers, toolbar callbacks/disabled undo, modal close/native Back and no gameplay scrolling.
2. Run `cd mobile && npx jest --runInBand src/components/board-games/board-games.test.tsx` to RED.
3. Implement neutral components consuming the contract above. Use native View/Text/Pressable; no DOM-only chessboard package, remote fonts or art.
4. Rerun GREEN; commit foundation before screen integration.

- [x] Shared native board, controls and dialogs tested (5 tests and typecheck at `6975abf`; independent spec PASS and quality APPROVED).

### Task 7: Playable Chess screen

**Files:** create `mobile/src/games/chess/Screen.tsx` and `Screen.test.tsx`.

1. RED render tests: initial turn, tap-select/move, legal hints, illegal tap no move, undo, flip preserving position, restart Cancel/confirm, help, explicit promotion choice/Cancel, checkmate lockout and no storage writes.
2. Implement default `ChessScreen(GameProps)` and `PreviewChess`, using the pure adapter and shared components. Use recognizable locally rendered pieces with meaningful names.
3. Keep engine fixtures in tests via mocking only initial setup; no production browser state injection or fixture APIs.
4. Focused GREEN plus engine tests; commit.

- [x] Chess player flows and native screen tests pass (13 screen + 81 engine tests).

### Task 8: Playable Checkers screen

**Files:** create `mobile/src/games/checkers/Screen.tsx` and `Screen.test.tsx`.

1. RED render tests: select/move, mandatory-jump guidance, continuing same piece, king identity, blocked/endgame lockout, partial-chain undo, flip, restart Cancel/confirm, help and no storage writes.
2. Implement default `CheckersScreen(GameProps)` and `PreviewCheckers`. Clearly distinguish Black/Red pieces and kings using shape/border/crown markers as well as color.
3. Focused GREEN plus engine tests; commit.

- [x] Checkers player flows and native screen tests pass (7 screen + 70 engine tests; full TypeScript check passed).

### Task 9: Registry and library integration

**Files:** `mobile/src/games/registry.ts`, `types.ts`, `mobile/src/App.tsx`, `App.test.tsx`, `README.md`, `docs/adding-a-game.md`, `docs/privacy.md`.

1. RED the existing registry assertion to six exact unique IDs; add both hub→game→hub journeys, no fake best-score UI for board games, session reset and preservation of legacy store data.
2. Add the two registry entries and generic optional library metadata only. No new routing switch or hardcoded chess/checkers branch in App.
3. Update user instructions, module structure and dependency/license notice; link this tracker.
4. Rerun App/shared/board-game tests and typecheck; commit.

- [x] Both games discoverable; existing scores/saves untouched; documentation updated (21 App tests and 16 focused browser journeys).

### Task 10: Repeatable browser QA and full regression

**Files:** create `qa/board-games-smoke.cjs`; integrate in `qa/tablet-smoke.cjs` so existing CI executes it.

1. Add real tap/click chess opening and Fool's Mate, undo/result reset, flip, help/restart journeys and checkers opening/capture/undo across existing eight viewports. No engine calls or injected browser gameplay state.
2. Use touch-capable contexts for actual touch activation, keyboard activation for semantic controls, snapshots of local save before/after, console/page/HTTP error capture and no-scroll/visible-square/action geometry checks.
3. Append each viewport result to evidence JSON, then count/dedupe programmatically. Screenshots at tablet landscape, portrait, phone and short landscape for both games. Inspect actual images before acceptance.
4. Run the same frozen-revision CI sequence: `npm ci`, `npm run typecheck`, `npm test`, `npm run check:expo`, `npm run export:android`, `npm run export:web`, `npm run test:tablet`. Run dependency audit separately and distinguish pre-existing advisories.

- [x] Full source/type/Expo/export gates pass (frozen v3 clean install: 12 Node tests, 743 Jest tests across 35 suites; Node 22.22.0).
- [x] All existing and new browser journeys pass (8/8 viewports, 16 unique board-game journeys, no captured browser errors); screenshots inspected; preview ports 8127/8128 no longer listening.
- [x] Exact-revision specification review PASS, followed by fresh authorized quality review APPROVED at v3. Findings require RED regressions and fresh affected gates/review.

### Task 11: PR and final handoff

1. Reconcile this tracker and README with actual proof, leaving unperformed native/release gates visibly pending.
2. Check `git diff --check`, explicit staged paths and no runtime artifacts. Push only the feature branch; create PR with plan link, scope, tests and proof limitations.
3. Read the PR back, wait for exact-head CI and report link/results with the detailed plan attached or linked. Do not merge main.

- [x] [PR #12](https://github.com/fantasticsquirrel/misc_and_games/pull/12) opened; exact source head `b27b4c651669322265a119197b07b58a4f4694d0` verified green in [App checks run 35676812935](https://github.com/fantasticsquirrel/misc_and_games/actions/runs/35676812935). Subsequent evidence-only commits retain the same application/test sources and are checked by the PR workflow too.

## AI extension: five offline difficulty levels

### Product contract

- Keep pass-and-play as the initial mode. **New game** opens setup with **Two players** / **Play computer**, five numbered levels (**Beginner, Easy, Medium, Hard, Expert**) and the human side (**White/Black** in Chess, **Black/Red** in Checkers). Medium is the default AI level. Only **Start new game** applies draft choices and discards the old position; Cancel/Close/native Back preserve the current match.
- Show current opponent/level in the board status and whose turn it is. Block human board input during the computer turn, while paused or while a dialog is open. Computer Black/Red means the person starts; choosing the other side makes the computer open. Orient the new board toward the chosen human side; manual Flip remains display-only.
- Preserve the two-row toolbar and no-scroll gameplay. Put setup choices in the existing scrollable modal, not an extra toolbar row. Show **Resume computer** beside Flip board only when background/error-paused, so short screens retain reachable 48dp controls.
- Search must respect all existing rules, draws and history. Chess chooses an explicit promotion; Checkers searches/applies a whole legal turn, including every forced jump, never a partial chain. No external service, downloaded engine, new runtime dependency or native-only engine bridge.
- Difficulty is a real search/selection difference, not a cosmetic delay: level 1 selects a random legal turn; higher levels use material/position evaluation and progressively deeper alpha-beta search with hard node budgets. These are relative casual difficulties, **not measured Elo ratings** or a claim of tournament strength. Tests must demonstrate tactical choice plus deeper-search behavior, and benchmark actual limits before fixing the final budgets.
- Work yields frequently through a typed `SearchTask<Move>` generator. The common scheduler runs bounded time/step slices separated by timers; it owns cancellation and catches failures. On failure, expose a paused/retry state rather than making an illegal move or silently switching modes.
- Every accepted human move, restart, dialog opening, mode change, background transition and unmount invalidates stale computer callbacks. Flip must not reset a search. Foreground never auto-resumes after background; visible Resume computer explicitly restarts from current state.
- No player turn undo in either mode. Accepted moves and partial capture chains stay committed. Confirmed New game, dialogs, backgrounding and exit still cancel obsolete computer work; Resume remains available for background/error holds.
- Options and boards remain session-only; no shared score/settings/progress writes. Existing four games and their saves remain unchanged.

### Shared contracts and work partition

- `mobile/src/games/board-ai/types.ts`: `AiLevel = 1|2|3|4|5`; `BoardMatchOptions {opponent:'human'|'computer'; level:AiLevel; humanFirst:boolean}`; `SearchResult<M> {move:M|null;nodes:number;depth:number}`; `SearchTask<M> = Generator<void,SearchResult<M>,void>`.
- Chess lane owns only `games/chess/ai.ts` and `ai.test.ts`: export `searchChess(state:ChessState,level:AiLevel,rng?:()=>number):SearchTask<ChessMove>` and `CHESS_AI_LIMITS` with distinct per-level depth/node budgets. Replay original history into a private chess.js instance; do not mutate caller state or existing engine APIs.
- Checkers lane owns only `games/checkers/ai.ts` and `ai.test.ts`: export `searchCheckers(state:CheckersState,level:AiLevel,rng?:()=>number):SearchTask<CheckersMove[]>` and `CHECKERS_AI_LIMITS`. Count search depth in completed turns and preserve American crowning/forced-jump semantics. Use lazy expansion and bounded work, including jump-path discovery.
- Scheduler lane owns only `games/board-ai/useComputerTurn.ts` and `.test.tsx`: `useComputerTurn<M>({enabled,active,jobKey,create,onResult})` returns `{paused,error,resume,cancel}`. `enabled` means computer mode (even on human turn), `active` means a live computer turn with no dialog; `jobKey` is the immutable position identity; `create:()=>SearchTask<M>`; `onResult:(move:M|null)=>void`. Initial work is deferred so the thinking UI paints; callbacks stay fresh without restarting on unrelated renders. `cancel()` must invalidate callbacks synchronously. Listeners only exist when enabled; background requires explicit resume. Never invoke onResult after cancellation or catch an error as success.
- Coordinator owns setup presentation, screen integration/tests, registry copy, QA, docs and final integration. All lanes use isolated worktrees from the same contract commit, never edit each other's files or this tracker, and return committed SHAs with RED/GREEN evidence. No full/browser/native builds in parallel lanes.

### Checkpoints and tests

- [x] **AI1 — Chess search:** write RED tests, implement legal/deterministic/immutable five-level search, verify mate/material/trap choices, promotion, castling/en-passant legality, repetition/terminal no-op, cancellation and node bounds. Benchmark opening/middlegame search; focused GREEN, commit, then independent spec and quality review.
- [x] **AI2 — Checkers search:** RED→GREEN for five levels, mandatory captures, full branching chains, kings, crowning ending turn, terminal/draw no-op, immutable inputs, tactics and bounded cooperative work. Benchmark representative positions; commit and independent spec/quality review.
- [ ] **AI3 — Scheduler/setup:** RED→GREEN tests for deferred/yielding work, successful result exactly once, synchronous cancellation, duplicate/stale callbacks, search failure/retry, unmount cleanup, inactive/background and explicit foreground Resume. Verify setup has exactly five levels and safe draft cancellation.
- [ ] **AI4 — Both playable screens:** RED→GREEN for human/computer ownership at all levels and both sides, real legal computer opening/reply, automatic computer promotion, full checkers chains, terminal lockout, absence of Undo before/during/after reply and through partial captures/results, restart/cancel/setup changes, dialog/background/unmount cancellation, pass-and-play preservation and no save writes.
- [ ] **AI5 — Browser proof:** real UI setup and legal move/reply for all five levels in both games; both human sides; computer-turn input lockout; absent Undo, confirmed-restart cancellation, setup cancellation, switching back to two players and progressed-board exit/re-entry. Retain the complete eight-viewport existing-game/board matrix and inspect real setup/thinking/gameplay screenshots at phone/portrait/short landscape. Do not inject production game state.
- [ ] **AI6 — Final delivery:** reconcile this tracker and user docs; fresh frozen-revision clean install, typecheck, complete tests, Expo check, Android/web exports and browser matrix; exact-revision spec then quality admission; update PR #12 and watch final-head CI. No merge or release authorization is implied.

The existing source plan, checklist and evidence below remain historical proof for the initial two-player implementation. AI-specific evidence is appended here as verified; device/release proof remains separately gated.

### Historical AI evidence before baseline delivery

- Chess search committed as `918c62b` and integrated as `31c362e`; 125 focused AI/rules tests and typecheck passed. Independent spec PASS (`deleg_f210e723/task-1`) and quality APPROVED (`deleg_87cb1f19/task-0`). Checkers search `79b7a40`, integrated `ccc1f79`, passed its focused suite and independent spec (`deleg_bb7f1153/task-0`) / quality (`deleg_f210e723/task-2`).
- The local Node 22.22.0 calibration at `/tmp/lgh-ai-calibration.json` drains actual generators on opening/progressed legal boards (20 cases), preserving inputs. Chess depth targets are 0/1/2/3/4 with node limits 1/256/1200/1800/3600; Checkers completed-turn targets are 0/1/3/5/7 with limits 64/128/1200/6000/15000. Incomplete deeper iterations retain the last complete result; a target is not a guaranteed reached depth. This is desktop JS calibration, not installed-device performance or Elo evidence.
- Shared setup passed spec/quality (`deleg_d7e76184`, `deleg_95cf4c4c`). Scheduler review found human-turn background Resume and throwing-result callback gaps; three RED regressions became GREEN in `3bbf95c`. Initial corrected scheduler spec/quality passed, then screen integration revealed that cancelling inactive human-turn work could wrongly latch pause and block promotion. Focused RED tests and a real browser Help → Close reproduction proved this second defect. The narrow correction preserves existing background/error holds but does not create a pause on an inactive human turn. Fresh final-candidate admission below supersedes earlier scheduler/screen approval.
- Initial integrated full gate passed 894 Jest tests / 40 suites, 13 Node tests, typecheck and web export. Exploratory offline browser matrix passed 60 game/level/side cases across phone, landscape and inset-short layouts, with real screenshots inspected. Those results predate the dialog/promotion fix and expanded status/help copy: they are diagnostic evidence, **not final approval**.
- Earlier execution approval prompts expired; these are not evidence of user consent. The latest explicit “Continue, but disable the turn undo feature” authorizes resuming the remaining isolated checks/review and PR #12 update with no player undo. No merge or release was authorized.
- First frozen AI candidate `0920b3bd68ffb9c75021a436ec3929c6bc1550bd663eae93e43a28f7cb19495b` (118 files, `/tmp/lgh-ai-candidate-v1.json`) is superseded. Source/install/test/export stages completed in `/tmp/lgh-ai-ci-dhvsjf8j`, but its browser gate failed: earlier game-mode journeys left the Playwright context clock paused. The AI runner now creates a fresh real-clock context, copies only saved state, collects its own errors, and closes it on success/failure. A startup/cleanup unit regression was RED before this change; an actual frozen-parent browser proof passed all 20 game/level/side cases at the inset-short viewport without changing the parent clock. This is supplementary proof, not the final full matrix.
- Final v1 screen/scheduler spec review (`deleg_88d13962/task-0`) also found error pause could be cleared by opening/closing a dialog. The correction stores failure ownership by immutable position key, preserves it across dialogs and backgrounding, and clears it only on explicit Resume, a replacement position/match, or disabling computer mode. Search creation, generator and result-validation failures, both game screens and stale callback isolation are covered; coordinator source readback matches the fix and 74 focused tests plus typecheck passed. The integration/doc v1 spec (`deleg_88d13962/task-1`) passed; both verdicts are superseded by final-candidate admission.
- Latest no-undo revision removes the shared action, both screen handlers and human-turn checkpoints while retaining engine/search history. Pass-and-play regressions failed 18 cases before the change; a focused computer-mode regression failed 12 cases before the change. The affected suites then passed except one Checkers help-copy expectation, corrected and rerun 7/7 GREEN. Typecheck and 5 Node integration guards passed. Browser journeys now assert absence of Undo, committed moves/results and confirmed-restart cancellation; current final full gates/review remain pending.
- Final fresh source/runtime/browser gates and exact-candidate spec then quality review remain pending. No AI changes have yet been pushed or released.

## Explicitly separate release / device follow-up (not part of this source PR)

- [ ] User authorizes merge to main.
- [ ] User authorizes version/signing/release build and distribution of updated Android app.
- [ ] New signed APK/AAB is produced and identity/certificate/source provenance verified.
- [ ] Installed Android tablet/phone journeys verify touch, TalkBack focus, hardware Back, background/foreground, orientations and safe areas.

## Historical evidence ledger

- Baseline screen/engine/shared reviews: spec PASS then quality APPROVED; screens committed as `fdaa763`.
- Registry integration: all 21 App tests and full typecheck passed.
- First clean-install CI attempt: 12 Node tests and 742 Jest tests passed, then Expo online compatibility rejected baseline `expo@56.0.21` (expected `~56.0.22`). Updated only the SDK 56 patch and corresponding lockfile/config assertion; `check:expo` now passes. Earlier full-gate/review evidence must be refreshed for this dependency change.
- The second clean-install attempt passed 12 Node + 742 Jest tests, typecheck, Expo compatibility and both Android/web exports. Browser testing exposed that React Native Web ignores the native selected-state prop; keyboard selection worked but the DOM did not announce its state. Added a RED regression and web-only `aria-pressed` for square toggle buttons, preserving native selected state.
- Focused corrected board suite: 26 shared/screen tests, typecheck and web export passed. Real keyboard + coordinate-touch journeys passed for both games at all eight viewport sizes (16 unique journeys), including results/captures, undo, flip, reset, help, re-entry and unchanged local saves. Evidence: `/tmp/lgh-boards-focused/results.json` and adjacent PNGs.
- Final frozen source candidate: `9e43c7cc29f2b40324fa6d0adcbde58be0fcef7eb59c4bc1d36d954c6a7f1cff`, 107-file manifest in `/tmp/lgh-board-candidate-v3.json`. Coordinator and isolated CI snapshot both matched every file on resumption; post-admission changes are evidence-ledger updates and removal of a surplus EOF blank line in the third-party notice. License wording, application source and tests are unchanged.
- Final clean-install chain in `/tmp/lgh-board-ci-22w4e6r4` exited 0: `npm ci --no-audit --no-fund`, typecheck, 12 Node tests, 743 Jest tests / 35 suites, Expo compatibility, Android JavaScript export, web export and full browser regression. Local coordinator typecheck and the same full test suite also passed after resumption.
- Full browser evidence: `/tmp/lgh-board-ci-22w4e6r4/evidence/tablet/results.json`, 8 unique viewports and 16 unique board journeys (8 per game), all passed with empty error lists. Final screenshots were inspected at landscape, portrait, phone and inset-constrained sizes. The browser re-entry assertion follows a reset; progressed-board exit/reset is separately proved by the App tests, not by that browser assertion alone.
- Source SPEC passed at v3 (`deleg_705e4f0a`). The earlier quality reviewer continued after an approval timeout, so that verdict was not accepted as clearance. After the user's explicit approval to continue, a fresh independent reviewer completed all required reads, including the previously blocked documentation diff, and returned quality/security PASS at the same v3 identity (`deleg_52a1770f`). No blocking findings; no source changes required.
- Dependency audit: 10 moderate toolchain dependency entries, zero high/critical; the existing `uuid` advisory and `uuid@7.0.3` / `xcode@3.0.1` lock entries are unchanged from main. No `chess.js` advisory reported. This is not a clean-audit claim; see `docs/privacy.md`.
- Durable local evidence archive: `/root/.hermes/artifacts/little-game-hub/chess-and-checkers-evidence.zip` (32 board screenshots, full browser results, source manifest and audit). SHA-256: `974d66f2fa4ecb6d1c88cc497d5296983b5a8cc13970ee191d0c74bc29262d6e`.
- Source delivered in [PR #12](https://github.com/fantasticsquirrel/misc_and_games/pull/12). All GitHub Actions steps passed for source head `b27b4c651669322265a119197b07b58a4f4694d0` in [run 35676812935](https://github.com/fantasticsquirrel/misc_and_games/actions/runs/35676812935), including fresh install, full tests, both exports and browser regression. Downloaded `tablet-preview-evidence` independently confirms 8 passing viewports, 16 unique board journeys and no captured browser errors. The PR checks expose the latest evidence-only head's status.
- Native APK/release remains separately gated. The user authorized only review, plan reconciliation, feature-branch commit/push, PR creation and CI verification—not merge or publication. PR remains open, with no auto-merge enabled; the original checkout and remote main remain untouched.
