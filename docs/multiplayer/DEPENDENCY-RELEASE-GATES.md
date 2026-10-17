# Dependency release gates: verified 2026-10-17

## Release decision

**Release remains blocked by the existing dependency-security gate.** A fresh
registry audit reports **47 high affected-package records**, zero critical,
moderate, low, or informational records. These reduce to two upstream
advisories, not 47 separate defects. The production-filtered root audit still
reports **24 high records**. Neither result is clean, waived, or suppressed.

No compatible published replacement that removes both advisories was found.
The current SDK 56 packages are already at their registry SDK-56 tags. Even
the latest Expo SDK 58 CLI still depends on the affected `node-forge` release.
A disruptive SDK migration therefore cannot, on its own, clear this gate.
No manifest, lockfile, installed dependency, or application source was changed
for this investigation.

Checked local synthetic snapshot: `511414d65f7f09e21d17dc2023a4d8f79ccc25f2`.
Its reviewed source was published on the canonical full remote tree as
`e28758eb7d38a3bfd98c858e7ea945e074a1bc13`. The synthetic local history is
not release provenance; use the canonical source commit for artifacts.
Checked lockfile SHA-256:
`185e81e43fb7218a39cf66245a72099aad2b6571ecde866ebb21c731f150aa12`.
Probes ran with Node `24.19.0` and npm `11.9.0`.

## Upstream state and available versions

### braces

- Installed and registry latest: `braces@3.0.3`; its only installed package
  parent is `micromatch@4.0.8`, whose latest version is also `4.0.8` and whose
  dependency remains `braces: ^3.0.3`.
- [GHSA-vfj7-8cjw-p6xm](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm)
  covers versions through `3.0.3` and lists **no patched version**. Deeply
  nested patterns can exhaust the stack in recursive AST walkers.
- [Upstream issue #70](https://github.com/micromatch/braces/issues/70) remains
  open. The maintainer disputed the report on October 5; that disagreement is
  not a released fix or a withdrawal of the reviewed advisory.
- The installed consumers of `micromatch` are Expo's `@expo/metro-file-map`,
  Metro's `metro-file-map`, and Jest's core, transform, config, haste-map, and
  message-util packages. Both Metro and Jest branches must be addressed.

### node-forge

- Installed and registry latest: `node-forge@1.4.0`.
- [GHSA-86w9-cpqp-85rv](https://github.com/advisories/GHSA-86w9-cpqp-85rv)
  covers versions through `1.4.0` and lists **no patched version**. The defect
  is incomplete nested DigestAlgorithm validation during RSA PKCS#1 v1.5
  signature verification, enabling forgery with low-exponent RSA keys.
- [Upstream PR #1152](https://github.com/digitalbazaar/forge/pull/1152)
  proposes a validation check and regression test, but remains **open**.
  A proposed patch is not an approved or published upstream release. Its
  changelog mention of a future version must not be treated as an npm release.
- Installed entrances are `expo@56.0.23 > @expo/cli@56.1.26 > node-forge@1.4.0`
  and the same CLI through `@expo/code-signing-certificates@0.0.6`.

### Upgrade/removal checks

These values were read from the npm registry with `npm view`, rather than
inferred from package major versions. Registry package pages:
[braces](https://www.npmjs.com/package/braces),
[node-forge](https://www.npmjs.com/package/node-forge),
[Expo](https://www.npmjs.com/package/expo),
[Expo CLI](https://www.npmjs.com/package/@expo/cli).

| Candidate | Verified state | Consequence |
| --- | --- | --- |
| SDK 56 patch update | `expo` SDK-56 tag `56.0.23`, CLI tag `56.1.26`, Expo Metro file-map tag `56.0.4`, all already installed | No newer tagged compatible fix found |
| SDK 57 | Expo tag `57.0.30`; CLI `57.0.31` still requires `node-forge ^1.3.3` and signing certificates `^0.0.6` | Forge remains affected |
| SDK 58 | Latest Expo `58.0.14`; CLI `58.1.11` still requires `node-forge ^1.4.0` and signing certificates `^0.0.7` | Forge remains affected |
| Signing certificates `0.0.7` | Latest; still requires `node-forge ^1.4.0` | Override/update cannot resolve the defect |
| Expo Metro file-map `57.0.4` / `58.0.5` | No longer declares `micromatch` | Useful only within a validated aligned migration; does not remove SDK-56 Metro/Jest paths by itself |
| Jest `30.5.2` | Latest; inspected current core/config/haste-map metadata no longer declares `micromatch` | Requires aligned Jest Expo/native-test migration; does not resolve Expo's forge dependency |

[Expo's current CLI manifest](https://github.com/expo/expo/blob/main/packages/@expo/cli/package.json)
independently confirms the current `node-forge ^1.4.0` dependency.

Removing Expo/Metro/Jest or replacing their APIs is not a bounded dependency
cleanup: the app uses Expo modules, a native Expo LAN module, Metro exports,
and the Jest Expo test preset. A bare React Native/toolchain migration or a
self-maintained cryptography/glob fork would introduce a substantially
different review and maintenance burden. No such replacement is proposed as
a release shortcut. `npm audit fix --force` still proposes Expo `44.0.6` for
forge and must not be used.

## Verified runtime boundaries

### Compiled Android and web JavaScript

A fresh production Metro export, with source maps written outside the
repository, succeeded for both platforms. The source-map inventories contain:

| Platform | Unique sources | `braces`, `micromatch`, `node-forge`, or Expo signing-certificate sources |
| --- | ---: | --- |
| Android Hermes bundle | 773 | None |
| Web JavaScript bundle | 415 | None |

Both contain the standalone
`expo/node_modules/@expo/cli/build/metro-require/require.js` loader. This
runtime loader is distinct from the CLI's Node signing/build machinery;
claiming that every file originating in the CLI package is absent would be
incorrect. Neither vulnerable leaf nor the certificate package appears in
the emitted JavaScript source inventory.

The app's `updates.enabled` is `false`, and no update-signing certificate is
configured. Source inventory verifies these specific JavaScript bundles;
it is not an APK/native-library SBOM, a signing attestation, a device test,
or a proof that all possible application vulnerabilities are absent.

Exported binary SHA-256 values:

- Android `index-69c4da362d2a63ddde82cf276b0f2cdc.hbc`:
  `368c8345e41b642ab5fea427287c478ba9b1dfab626beccd6ee22a1cafa1bd3b`.
- Web `index-e761f28c8f79d30f7e2e74538541b4ba.js`:
  `c3104d864ebec1c142545883c885be0a5281677f260851c0b65fc75b4858f19d`.

The source maps are private investigation outputs, not files to publish with
the release.

Exact source-map paths:

- `/tmp/capture-dependency-bundle-inventory-20261017/_expo/static/js/android/index-69c4da362d2a63ddde82cf276b0f2cdc.hbc.map`
- `/tmp/capture-dependency-bundle-inventory-20261017/_expo/static/js/web/index-e761f28c8f79d30f7e2e74538541b4ba.js.map`

### Assembled LAN server

The repository's real `deploy/lan-server/assemble-runtime.mjs` completed into
a fresh external directory. Its generated `runtime-dependencies.json`
contains **21 dependency packages**, including five internal game/protocol
packages, `chess.js`, `pg` and its transitive dependencies, and `ws`.
It contains **no `braces`, `micromatch`, or `node-forge`**. A separate traversal
of installed declared runtime dependencies agrees: 22 packages including
the server itself, and none of these leaves. The assembler also completed
its module/import, registry, protocol, and migration-ledger checks.

Complete assembled dependency inventory:

```text
@little-game-hub/game-capture-globe@0.1.0
@little-game-hub/game-checkers@0.1.0
@little-game-hub/game-chess@0.1.0
@little-game-hub/game-core@0.1.0
@little-game-hub/protocol@0.1.0
chess.js@1.4.0
pg@8.23.1
pg-cloudflare@1.4.1
pg-connection-string@2.14.1
pg-int8@1.0.1
pg-pool@3.14.0
pg-protocol@1.16.1
pg-types@2.2.0
pgpass@1.0.5
postgres-array@2.0.0
postgres-bytea@1.0.1
postgres-date@1.0.7
postgres-interval@1.2.0
split2@4.2.0
ws@8.22.0
xtend@4.0.2
```

This is evidence about the assembled Node runtime, not a fresh database
integration run, complete installer build, or deployment. The installer build
still executes the monorepo toolchain to produce its payload, so build-time
dependency exposure remains relevant.

`npm audit --workspace server --omit=dev` is **not a clean-server proof**:
on the shared workspace lockfile it returns three high records for
`jest-message-util`, `micromatch`, and `braces`. None is in the assembled
runtime manifest. Preserve this result rather than relabeling the filtered
audit as clean; use the actual assembled inventory for runtime boundaries.

### Build, development, test, and signing tools

- `braces` is installed and loaded by `micromatch`. Inspection of the installed
  Metro/Jest consumers found the default matcher, `some`, and `any` APIs;
  these call `picomatch`, not `braces`' AST walkers. In-memory instrumentation
  confirmed representative brace-pattern calls to these APIs, `matcher`, and
  `makeRe` do not invoke `braces`; the `micromatch.parse` positive control
  does invoke it. This is limited call-site evidence, not removal of the
  dependency or a general guarantee for every possible tool/configuration.
- `node-forge` is used directly by Expo CLI's iOS signing-info helper to parse
  local certificates. Expo's signing-certificate package also has real
  verification calls in `validateSelfSignedCertificate`,
  `signBufferRSASHA256AndVerify`, and development CSR handling. Expo Go
  manifest signing can enter this tooling. These are Node tool paths, not
  the emitted game/client or assembled LAN-server request handlers.
- QA tooling is broader than the audit's installed dependency edges.
  Playwright's bundled `lib/matchers/expect.js` also contains vendored
  micromatch/braces code. No claim is made that the package-manager audit is
  a complete bundled-code vulnerability inventory.

The narrower observed runtime exposure does **not** authorize waiving the
documented high-advisory release gate.

## Exact probes and retained evidence

From the repository root, use a writable cache location if npm's default
home cache is unavailable. Audit commands intentionally exit nonzero while
findings remain; inspect their JSON rather than calling them execution errors.

```sh
npm audit --json --cache /tmp/capture-dependency-read-cache \
  --fetch-retries=0 --fetch-timeout=15000
npm audit --omit=dev --json --cache /tmp/capture-dependency-read-cache \
  --fetch-retries=0 --fetch-timeout=15000
npm audit --workspace server --omit=dev --json \
  --cache /tmp/capture-dependency-read-cache \
  --fetch-retries=0 --fetch-timeout=15000

# Repeated for braces, node-forge, micromatch, expo, @expo/cli,
# @expo/code-signing-certificates, jest, jest-expo, @expo/metro-file-map:
npm view PACKAGE version dist-tags dependencies --json \
  --cache /tmp/capture-dependency-read-cache \
  --fetch-retries=0 --fetch-timeout=15000

# Explicit migration-candidate dependency probes:
npm view @expo/cli@57.0.31 version dependencies.node-forge \
  dependencies.@expo/code-signing-certificates --json \
  --cache /tmp/capture-dependency-read-cache

(cd mobile && EXPO_NO_TELEMETRY=1 EXPO_OFFLINE=1 \
  node ../node_modules/expo/bin/cli export \
  --platform android --platform web --dump-sourcemap --max-workers 2 \
  --output-dir /tmp/capture-dependency-bundle-inventory-20261017)

# Destination must be new, empty, canonical, and outside the checkout:
node deploy/lan-server/assemble-runtime.mjs "$PWD" \
  /tmp/capture-dependency-server-runtime-20261017
```

Retained execution evidence:

- `/tmp/capture-dependency-release-audit-20261017.json`
- `/tmp/capture-dependency-production-audit-20261017.json`
- `/tmp/capture-dependency-server-audit-20261017.json`
- `/tmp/capture-dependency-bundle-inventory-20261017/` (bundles, maps, and
  sorted `.map.sources.json` lists)
- `/tmp/capture-dependency-bundle-inventory-summary-20261017.json`
- `/tmp/capture-dependency-server-runtime-20261017/runtime-dependencies.json`

Temporary evidence is not durable release storage. The verified counts,
versions, decisions, artifact hashes, and reproducible probes above remain
in this document if temporary files are removed.

## Honest unblock criteria and required validation

1. Obtain a verified published upstream fix for each remaining vulnerable
   leaf, or a compatible upstream parent release that genuinely removes it.
   A future semver-compatible `braces` patch can satisfy `^3.0.3`; a future
   semver-compatible `node-forge` patch can satisfy `^1.3.3`. Verify the
   actual published version and advisory status when available. No future
   version number is assumed to exist or be fixed.
2. If one branch instead needs an aligned SDK/Jest migration, evaluate the
   complete resolved graph first. Removing only Jest's or only Metro's
   `braces` path is incomplete, and current SDK 57/58 cannot remove forge.
3. Update the lockfile reproducibly, retain registry integrity/provenance,
   run clean `npm ci`, and verify `npm ls --all` and both full/production
   audits. Do not use an audit omission, an allowlist, package renaming,
   version spoofing, empty shim, or an unreviewed fork as the fix.
4. Re-run Expo dependency alignment, all workspace typechecks, root/mobile/
   server/spike tests, real PostgreSQL-backed lifecycle tests, Android/web
   exports, source inventories, native LAN module lint/JUnit/APK checks,
   and the actual-app browser regression workflow. An SDK migration also
   requires revalidating native ABI/module and supported-device behavior.
5. Reassemble the server and run installer/operations integration checks;
   verify artifact provenance against the final source revision. Recheck
   the other release gates in `RECOVERY-VERIFICATION-2026-10-17.md`.

The bounded safe action today is to retain the held release and this
verified exposure assessment. Upstream fixes, a fully reviewed alternative
dependency implementation, or an explicit owner risk-acceptance decision
would be separate decisions. None has occurred here, and this document
does not authorize an exception.
