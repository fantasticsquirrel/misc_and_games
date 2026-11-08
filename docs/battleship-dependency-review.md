# Battleship dependency security decision record

Reviewed 2026-11-08. This supplements [implementation evidence](battleship-implementation-evidence.md); it is not a clean-audit or release waiver.

## Comparable baseline and outcome

The feature starting at `5228039` and isolated `origin/main` `bb7f437` have identical normalized affected-package/severity/range/advisory records under the same current audit: 22 records (9 low, 10 moderate, 3 high), representing **16 distinct advisories**. None was introduced by Battleship. Three high package records are not three distinct high advisories.

Final full audit: **15 low, zero moderate/high/critical**, all propagation from one distinct advisory. With dev dependencies omitted: **7 low**, same root advisory. Both audit commands exit nonzero; A06 remains open. Audit flags describe installation scope, not proof of native runtime execution.

## Advisory inventory

| Package | Severity | Official advisory | Affected range | Disposition |
| --- | --- | --- | --- | --- |
| deepmerge | low | [GHSA-gcqx-w48m-w2h4](https://github.com/advisories/GHSA-gcqx-w48m-w2h4) | `>=4.2.0 <=4.3.1` | Unpatched upstream; retain hold |
| glob | moderate | [GHSA-3g3m-2fjr-6pw4](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4) | `>=9.0.0 <=14.0.1` | Resolved with 14.0.4 |
| minimatch | moderate | [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249) | `>=7.0.0 <11.0.1` | Resolved with 11.0.5 |
| node-forge | high | [GHSA-86w9-cpqp-85rv](https://github.com/advisories/GHSA-86w9-cpqp-85rv) | `<=1.4.0` | Resolved with 1.4.3 |
| node-forge | low | [GHSA-4642-5mcj-2rqw](https://github.com/advisories/GHSA-4642-5mcj-2rqw) | `<=1.4.0` | Resolved with 1.4.3 |
| node-forge | moderate | [GHSA-6wvx-3r32-xmcg](https://github.com/advisories/GHSA-6wvx-3r32-xmcg) | `<=1.4.0` | Resolved with 1.4.3 |
| node-forge | moderate | [GHSA-525v-9gp9-w22h](https://github.com/advisories/GHSA-525v-9gp9-w22h) | `<=1.4.0` | Resolved with 1.4.3 |
| node-forge | high | [GHSA-7wch-p9px-956x](https://github.com/advisories/GHSA-7wch-p9px-956x) | `<=1.4.0` | Resolved with 1.4.3 |
| node-forge | low | [GHSA-h6cr-wjv9-3cpp](https://github.com/advisories/GHSA-h6cr-wjv9-3cpp) | `<=1.4.0` | Resolved with 1.4.3 |
| node-forge | low | [GHSA-4487-j8r4-4g2f](https://github.com/advisories/GHSA-4487-j8r4-4g2f) | `<=1.4.0` | Resolved with 1.4.3 |
| node-forge | moderate | [GHSA-5cwg-6vw7-rj6p](https://github.com/advisories/GHSA-5cwg-6vw7-rj6p) | `<=1.4.0` | Resolved with 1.4.3 |
| node-forge | high | [GHSA-jc66-7q78-782g](https://github.com/advisories/GHSA-jc66-7q78-782g) | `<=1.4.0` | Resolved with 1.4.3 |
| node-forge | high | [GHSA-8hrf-8g6f-7xwp](https://github.com/advisories/GHSA-8hrf-8g6f-7xwp) | `<=1.4.0` | Resolved with 1.4.3 |
| node-forge | high | [GHSA-hqq3-7jhf-c5jx](https://github.com/advisories/GHSA-hqq3-7jhf-c5jx) | `<=1.4.0` | Resolved with 1.4.3 |
| node-forge | high | [GHSA-5x38-2vff-x55p](https://github.com/advisories/GHSA-5x38-2vff-x55p) | `<=1.4.0` | Resolved with 1.4.3 |
| zod | high | [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) | `<4.6.6` | Resolved with 4.6.7 |

## Scope and compatibility rationale

- `@expo/cli` and `@expo/code-signing-certificates` use node-forge 1.4.3; real certificate generation, PEM roundtrip, validation and signing/verification passed. No production signing identity or credential was created or changed; test certificates are disposable.
- `@expo/cli` uses zod 4.6.7 through its actual DevTools plugin schema: valid, invalid and strict-extra parsing passed. This is a scoped leaf-major override, not an Expo framework migration.
- `glob@^13.0.0` is version-qualified to 14.0.4 for Expo config/plugins/CLI/fingerprint/Metro consumers. Real CLI/Metro discovery smokes pass. Legacy `test-exclude@6.0.0` must retain callable glob 7.2.3, which is outside this advisory range. Initial parent-based overrides incorrectly contaminated that resolver; direct import reproduced failure despite a green non-coverage Jest run. Those graphs were rejected. The accepted graph preserves nested glob 7.2.3; direct import, instrumentation predicate, and sync/async discovery pass.
- `@expo/fingerprint` uses scoped minimatch 11.0.5; matching/negation and actual Android workflow resolution passed. Glob 14 brings its own supported matcher dependency.
- Framework parent versions remain unchanged. Lock regeneration started from the original branch lock with targeted updates; no broad audit-fix/force upgrade, renamed package, suppressions or fork was used.

## Registry artifacts

Selected tarball URLs and exact integrity are retained below from the final lockfile (and remain machine-verifiable in `package-lock.json`).

| Package | Version | Registry tarball | Integrity |
| --- | --- | --- | --- |
| node-forge | 1.4.3 | https://registry.npmjs.org/node-forge/-/node-forge-1.4.3.tgz | `sha512-P6wzfh6t70avmV8FrVEAd/36sOPJQ+hkaJVX1Laap9J/77m7M0eyozDvc8SwnDf4P7MP94gwbAAo0rg3YVXT+g==` |
| zod | 4.6.7 | https://registry.npmjs.org/zod/-/zod-4.6.7.tgz | `sha512-g8W2D2kU6a8untc053fX1uVBKzM7yqAxW/3zwk83+6RyF2+SKOuV+c0wBDhUwzV1PaGapmZH+rmcUzPf+3CGwg==` |
| glob | 14.0.4 | https://registry.npmjs.org/glob/-/glob-14.0.4.tgz | `sha512-mMiwNKoJZ4HAIRVJxotO6LsNRReA30gQwP9E2/p94tfLv+jygCNpKDjhhSL6OLY6LE371EZm5EAf7RpYuUqlsw==` |
| minimatch | 11.0.5 | https://registry.npmjs.org/minimatch/-/minimatch-11.0.5.tgz | `sha512-snPlVppFcYWfLLFQGhDxUyBcHNtMlWmn3jtj7pEaO+DP8pqL0IvAzXhMYmn1z9ASNtgmwLBdFxSf4tMUB0OTKA==` |

## Remaining reachability and next action

`deepmerge@4.3.1` is consumed by `@expo/config@56.0.15` (`^4.3.1`) and `jest-config@29.7.0` (`^4.2.2`). These are developer build/configuration and test entrypoints, including a production-installed Expo tooling chain. Their configuration inputs can exercise the vulnerable merger; tooling exposure is real, not waived. There is no direct deepmerge/forge/zod/glob/minimatch import in the inspected game, mobile gameplay or server source. The production server manifest uses internal game/protocol modules, pg and ws, not Expo/Jest. This establishes a tooling-versus-gameplay boundary, not a claim that every packaged native binary has been exhaustively analyzed.

The live registry review found deepmerge 4.3.1 latest and no patched release. Closing the remaining security hold needs a patched upstream leaf/parent, a separately reviewed maintained patch, or an aligned framework/test-toolchain migration. No unsupported downgrade or unreviewed fork was selected.

## Verification record

Clean final `npm ci` and `npm ls --all` passed; a final full aggregate, workspace typechecks, Expo check, Android/web exports, two real rendered TLS journeys and both-store authority fixtures are recorded with exact counts and artifacts in the implementation evidence. Independent supervisor reproduced the legacy coverage failure and then confirmed corrected physical glob resolution and successful `test-exclude` import. This document adds no unexecuted test claim.

Raw comparable audit evidence: `/tmp/battleship-audit-before-full.json`, `/tmp/battleship-main-audit.json`, `/tmp/battleship-audit-final-full.json`, `/tmp/battleship-audit-final-production.json`. Consumer smoke logs: `/tmp/battleship-smoke-{node-forge,zod,glob,minimatch-fingerprint}-final.txt`.
