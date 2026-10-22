# Node 22.23.4 runtime refresh verification

Checked October 21, 2026. **Release held.** This is an unsigned local server test
candidate, not a household upgrade or a signed app/server release. Existing
published prerelease assets and installed hosts were not changed.

## Reason and exact pin

The [official October security release](https://nodejs.org/en/blog/vulnerability/october-2026-security-releases)
now lists Node 22.23.4 as available. It includes high-severity DNS, TLS and Brotli
fixes applicable to Node 22.x. Application-specific exploitability has not been
established. This runtime update does not resolve the separate npm dependency
advisories or waive any other release gate.

- Official archive: https://nodejs.org/dist/v22.23.4/node-v22.23.4-linux-x64.tar.gz
- Official checksum list: https://nodejs.org/dist/v22.23.4/SHASUMS256.txt
- Archive SHA-256: `b8492284c76a54baf58d61668dd0e41ee0fc98adabf9503d30f05d08f55b4406`
- Fetcher, incoming installer admission, builder image and test fixtures now
  agree on 22.23.4. Incoming 22.23.3 metadata is explicitly rejected by a
  regression. Installed-release recovery semantics and compatibility ranges
  were not changed. Protocol 3, all three production games and migrations
  001 through 006 remain unchanged.

## Candidate and provenance

- File: `little-game-hub-lan-0.1.14-53c53f4b6d155c4b.tar.gz`
- SHA-256: `6c50e5cb9f6c638fa1dfbcfd01ef841af5363ff7a1dc4961bff95e28d3e31ea5`
- Release ID: `0.1.14-53c53f4b6d155c4b`
- Base source revision: `e65478340057de70e953407531399d0eee99c25f`
- Recorded source tree state: `modified`; build epoch: `1792291049`
- Build Node and bundled Node: `22.23.4`
- All 269 internal manifest entries verified after extraction.

The old local checkout was unavailable. The server, shared packages, deployment
scripts, required packaging documents and lockfile were materialized through the
GitHub connector from the review branch. All 147 retrieved files matched their
canonical Git blob hashes before edits. This was a source subset, not a complete
Git checkout: mobile sources/assets were not reconstructed, and an unused large
authoring geography file could not be retrieved. No synthetic local commit is
presented as canonical provenance. The bundle is honestly marked modified
relative to the base commit, not falsely marked as a clean release build.

The accompanying `source-manifest.json` records SHA-256s for 133 materialized
server/package/deployment and packaging-input files after this refresh. Its
SHA-256 is `daea9d957de49acfce2e44e8c350be1bc371865184f5cb433dacd68d1e0f63ad`.
The non-packaged deployment README wording was clarified after the candidate
build; executable and included payload sources were unchanged. A future release
must be rebuilt from its chosen complete canonical commit and matched signed app.

## Checks completed

- Official checksum record matched the reviewed exact pin; archive bytes matched
  it and the extracted executable reported `v22.23.4`.
- `npm ci --ignore-scripts` succeeded with the existing unchanged lockfile.
- Server typecheck and build passed under Node 22.23.4. Applicable shared-package
  build scripts also passed.
- 17 focused bundle/Ubuntu-host checks passed under both Node 24.19.0 and the
  new Node 22.23.4. They include genuine installer metadata validation and old
  runtime rejection, without privileged host operations.
- 19 Python desktop launcher tests passed.
- 26 pure server checks passed under Node 22.23.4: production adapters, protocol
  rejection, resource cleanup and viewer authorization. An initial direct test
  attempt lacked built shared-package outputs; building those packages and
  rerunning resolved that harness prerequisite without source changes.
- `make-bundle.sh` completed unprivileged, using its real locked installation,
  compilation, assembly and official checksum-verifying runtime fetch flow.
- Extracted candidate Node loaded the assembled registry and verified exactly
  Capture, Checkers and Chess. JavaScript and shell syntax checks passed.

## Not passed or not run

- Full server/database/TLS suite stopped at the missing
  `/usr/lib/postgresql/16/bin/postgres` executable, before database/socket startup.
  No transport/security restriction was bypassed.
- Docker was unavailable; the updated Dockerfile was not built. The direct
  unprivileged packaging route above passed instead.
- Privileged installer integration, real Ubuntu/systemd install/update/rollback,
  physical household network and two-device Android checks were not run.
- No new mobile/browser/native build, signed APK, dependency audit or complete
  application test matrix is claimed by this runtime-only refresh.

The [release checklist](RELEASE-CHECKLIST.md),
[dependency gates](DEPENDENCY-RELEASE-GATES.md) and prior viewer/native evidence
remain in force. No PR, main change, Actions dispatch, paid resource, signing
change, deployment or published-asset replacement was performed.
