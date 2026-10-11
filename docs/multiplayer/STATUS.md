# LAN multiplayer implementation status

Date: 2026-10-11

Branch: `feature/lan-multiplayer-foundation`

## Milestone state

The first bounded Phase A foundation milestone is delivered on this branch. Phase A as a whole is **not complete**, and multiplayer is **not playable**. This milestone adds reusable rules and contracts only; it does not add networking, a server, deployment, pairing, lobbies, persistence, or multiplayer UI.

## Delivered

- Added private npm workspaces for `packages/game-chess`, `packages/game-checkers`, `packages/game-core`, and `packages/protocol` without adding a new third-party library.
- Moved the existing pure Chess and Checkers rule implementations into their game packages. The rule logic is unchanged from the prior mobile engines.
- Kept `mobile/src/games/chess/engine.ts` and `mobile/src/games/checkers/engine.ts` as thin, spy-compatible delegates so existing imports, offline AI, and version-1 save codecs continue to work.
- Added direct-package parity tests covering compatibility imports and exact Chess/Checkers version-1 save data, including Chess move history and a partial forced Checkers capture chain. Existing exhaustive rules/save suites still run through the mobile compatibility paths.
- Added a versioned `game-core` module contract with separate module/rules/state-schema versions, explicit migrations, multi-actor phases and pending decisions, injected randomness, structured accepted/rejected actions, outcomes that support elimination/multiple winners, and per-actor/spectator state and event projection.
- Added protocol version 1 validation for `game.action` commands. It bounds raw bytes, depth, value count, object keys, strings, identifiers, and revisions; rejects malformed/unsupported/extra fields and prototype-sensitive keys; and deliberately provides no client-supplied actor authority.

## Verification

- `npm test` — pass: 17 root Node tests, then 65 Jest suites / 1,177 tests / 0 failures.
- `npm run typecheck` — pass for `mobile` and all four package workspaces with strict TypeScript checks.
- `npm run check:expo` — pass: Expo reported dependencies up to date.
- `npm run export:android` — pass: Metro resolved the workspaces and produced a Hermes Android export (635 modules, one 2 MB bundle).
- `npm audit --omit=dev --audit-level=high` — **not clean**: 39 findings (12 moderate, 26 high, 1 critical) in the existing Expo/React Native dependency tree. The affected locked versions (`shell-quote`, `source-map-js`, `node-forge`, and `brace-expansion`) are unchanged from the branch base. Remediation may require stack changes and remains a release/security gate; it was not folded into this bounded extraction.
- `git diff --cached --check` and final staged file/path/security review — pass; the preexisting untracked `.hermes/` is excluded.

The repository has no `dev-gate`, `preflight`, `install-hooks`, `check-skills`, or `check-owasp` scripts. No substitute script result is claimed. Equivalent scoped evidence is the existing test/typecheck/Expo/export commands above, direct protocol abuse tests, dependency audit, source scans, whitespace check, and staged diff review.

## Scoped OWASP review

The workspace `SECURITY_OWASP_TOP10.md` checklist was reviewed for this milestone. Server-only controls remain pending because this change introduces no server or network surface.

| Category | Scoped result and quick evidence |
| --- | --- |
| A01 Broken Access Control | The protocol has no actor field; a top-level `actorId` claim is rejected as an unknown field. Actor identity must later come from authenticated match membership. Route/seat authorization remains for the server milestone. |
| A02 Cryptographic Failures | No credentials, keys, tokens, transport, or logs were added; a scoped secret/network source scan returned no matches. HTTPS/WSS and native trust/pinning are explicitly still required by the Phase A device gate. |
| A03 Injection | No database or shell execution was added. Tests reject malformed JSON and prototype-sensitive keys; the parser returns fixed rejection codes without reflecting input. |
| A04 Insecure Design | Tests reject oversized, over-deep, over-populated, long-string, invalid-revision, invalid-ID, unsupported-version, and client-actor command variants. Rate limiting, replay receipts, and coordinator authorization remain future server work. |
| A05 Security Misconfiguration | A scoped scan found no URLs, sockets, fetches, ports, debug server settings, or outbound calls in the new packages. LAN binding, Origin policy, headers, and firewall/container rules remain deployment work. |
| A06 Vulnerable and Outdated Components | Workspace versions are locked and no new external library was introduced. The npm audit failed with the 39 existing transitive findings recorded above; this is unresolved rather than waived. |
| A07 Identification and Authentication Failures | Authentication is not implemented in this milestone. The command schema prevents the client from choosing the acting identity; session expiry/revocation/throttling tests remain Phase B work. |
| A08 Software and Data Integrity Failures | All new packages are private, use the single lockfile, and expose bundled source only. No uploaded or dynamically loaded executable game modules were added; package/link entries were reviewed in the lockfile diff. |
| A09 Security Logging and Monitoring Failures | No server or logging path exists yet, and a scoped scan confirmed the new packages do not log command/private data. Structured denial/action logging and alert tests remain Phase B/F work. |
| A10 Server-Side Request Forgery | The new packages perform no network requests; the source scan found no fetch/socket/URL construction. Outbound allowlists and redirect tests become applicable only if a server feature later adds outbound access. |

## Remaining Phase A gate and next steps

Phase A still requires the secure native connectivity spike: two installed Android clients connecting to Linux over HTTPS/WSS, with local certificate trust or deliberately implemented native pinning, plus background/resume behavior. The proof must cover intended LAN access, rejection from unintended interfaces/networks, internet-disconnected operation, and no global cleartext/certificate bypass. A Metro export is not that proof.

The next bounded step should implement and document that isolated native TLS/LAN spike without yet building lobbies or gameplay networking. After the contract shapes are reviewed, later work can add explicit Chess/Checkers `GameModule` adapters that translate the legacy identity-preserving illegal-move no-op into structured rejection, followed by the Phase B test-only coordinator module. Dependency advisory remediation also needs a separately tested stack update before release.
