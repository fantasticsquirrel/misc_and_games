# Shattered lifecycle cleanup gate report

Date: 2026-10-17 (Europe/Berlin)

Branch and starting revision:

- `feature/capture-the-globe`
- `2d6bdc4fb6b82fcc942c8ca34e011ed9dd5fafb3`
- No merge from `main` was performed.

## Diagnosis

The preserved failure is deadline exhaustion, not a 900-second teardown hang.

- `evidence/capture-globe-shattered/lifecycle-timeout.log` reports the test timeout at `900004ms`, but the Node test process duration is `926212ms`.
- The timeout reporter line appears before the final lifecycle JSON. Node marked the test cancelled at 900 seconds while its async callback continued for about 26.2 seconds.
- `/tmp/capture-globe-evidence/lan-rematch-tablet.png` was written at `2026-10-17 00:04:57.430 +0200`; the parent runner wrote `server-tests.tap` at `00:04:57.736`. The last rematch action, final SQL assertion, result JSON, and old sequential teardown therefore finished at the end of the callback rather than hanging for the 900-second interval.
- The old `closeHttp` implementation (`server.close(); await once(server, 'close')`) did not cause this observed timeout: teardown returned after the already-fired test deadline. It was nevertheless a latent ordering defect because completion observation was registered after initiating close.

## Harness changes

- `server/test/resource-cleanup.ts`
  - Uses the HTTP server's close callback, atomically registering completion before close can finish.
  - Runs every cleanup stage in dependency order with a referenced 15-second rejection timer per stage.
  - Reports bounded start/complete/failed stage logs and aggregates failures.
- `server/test/resource-cleanup.test.ts`
  - Covers synchronous close completion.
  - Covers a stuck cleanup promise, continued later cleanup, explicit timeout rejection, and retention of the original assertion error.
- `server/test/capture-globe-browser.integration.ts`
  - Registers each acquired resource immediately.
  - Cleans Playwright, TLS, PostgreSQL, and static HTTP resources in reverse acquisition order.
  - Preserves functional/diagnostic failures when cleanup also fails.
  - Raises the measured 900-second lifecycle deadline to 1,200 seconds, leaving 274 seconds beyond the preserved 926-second callback and more than the maximum 60-second cleanup budget.
- `server/scripts/run-postgres-tests.mjs`
  - Includes the cleanup regression in the lifecycle selection.
  - Raises the supervising process bound to 1,290 seconds, allowing the 1,200-second test bound plus all cleanup bounds and reporting margin.

No production source, database, service, credential, package/lockfile, or `.hermes` file was changed. The pre-existing untracked `.hermes/` remains untouched. The original timeout log remains unchanged with SHA-256 `d06cf53acd39752bb64dbaa3df5f1aa99a4553e421bfbd5a5a8d66c6b6c04450`.

## Verification results

- `npm run typecheck --workspace server`: exit 0 (`/tmp/capture-globe-shattered-server-typecheck.log`, SHA-256 `f3088e5131b3af0e1ab9e8c2a193f2a2f717917fef4609f698ee61881f6210b2`).
- `npm run build --workspace server`: exit 0.
- `node --test --test-isolation=none server/dist/test/resource-cleanup.test.js`: exit 0, 2 passed, 0 failed/cancelled (`/tmp/capture-globe-shattered-cleanup-regression.log`, SHA-256 `1bf71189d32cad8cf4e7ae40a10789e93a5c508fc382de1c8190e29e95ca42e7`).
- `node --check server/scripts/run-postgres-tests.mjs`: exit 0.
- `git diff --check`: exit 0.
- Scoped OWASP Top 10:2025 source review: no access-control, authentication, cryptographic, query, network-listener, credential, or dependency behavior changed; cleanup labels are fixed strings and do not expose secrets; timers reject instead of hiding handles; aggregate errors retain the original failure; initialization cleanup is fail-closed. No package or lockfile changed. `npm audit --omit=dev --offline --json` returned exit 0 with no cached findings, but this offline result is not treated as a fresh registry audit or as overriding the documented inherited advisory gate (`/tmp/capture-globe-shattered-lifecycle-npm-audit.json`).

## Actual supervising-host verification — PASS

The managed Codex sandbox could not create the isolated PostgreSQL cluster; its failed attempt was not counted. The supervising host subsequently executed the unchanged `npm run test:capture-lifecycle` command with pipefail and preserved its entire output.

- Actual command exit: **0**.
- Tests: **3 passed, 0 failed, 0 cancelled**.
- Rendered lifecycle: **730616ms**; Node suite: **732110ms**.
- Offline seats **2–8**, LAN seats **2–8** all passed.
- Offline and actual PostgreSQL/TLS LAN: trade, deploy, fortify, attack, occupation, elimination, victory and rematch passed; private cards, reload/reopen, handoff, gestures and held/resumed AI assertions passed.
- Cleanup: Playwright **216ms**, TLS **2ms**, PostgreSQL pool **1ms**, HTTP **1ms**; all stages completed normally.
- Cleanup negative regression deliberately times out a fake stuck promise and verifies rejection, subsequent cleanup and original assertion retention; that expected diagnostic is not a lifecycle failure.
- Isolated cluster evidence: `/tmp/lan-phase-b-evidence-2026-10-16T22-31-14-287Z`; temporary database shutdown/cleanup completed before command exit.
- Full durable log: `evidence/capture-globe-shattered/lifecycle-cleanup-pass.log`, SHA-256 `4af448a8b0ac908b0a587d3cdfa4c7fae87c810066d87910b3b66decf24f3b20`.
- Server typecheck and cleanup regression logs copied alongside the pass log.
- Original timeout log preserved byte-for-byte.

Only harness/tests/evidence changed. Existing server64/mobile1291 geometry/types/exports/gesture results remain applicable to unchanged production source. No production service/database/credential changes, `.hermes` changes, or main merge.

Publication: harness and pass evidence committed as `e3e5fff` and pushed to `origin/feature/capture-the-globe` (remote advanced `2d6bdc4..e3e5fff`). This report is included in the follow-up documentation commit.
