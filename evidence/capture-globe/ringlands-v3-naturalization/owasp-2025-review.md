# Scoped OWASP Top 10:2025 review

Scope: only the Ringlands v3 naturalization layout, topology-preserving
authoring deformation, frozen compatibility fixture, generated geometry,
checkpoint renderer, and focused tests/docs. This is source/test review, not a
penetration test, dependency clearance, main-merge approval, or release
approval.

| Category | Scoped disposition |
| --- | --- |
| A01 Broken Access Control | No endpoint, role, permission, room authority, or projection code changed. The existing registered `ringlands-v3` ID and authoritative validation path are unchanged. |
| A02 Security Misconfiguration | No service, port, CORS, header, TLS, environment, deployment, or hosting configuration changed. The browser runner's inability to open a sandbox socket is an evidence-environment limit, not a product configuration change or passing runtime test. |
| A03 Software Supply Chain Failures | No dependency manifest or lockfile changed. Authoring continues to use the existing exact `shapely==2.1.2` pin, and checkpoint fallback invokes the already-installed ImageMagick binary by argument vector without a shell. The earlier v3 evidence's advisory count was not refreshed and remains historical; inherited advisory remediation is still an open release gate. |
| A04 Cryptographic Failures | No cryptography, credential, secret, session, certificate, signing, or transport implementation changed. No service or credential material was used. |
| A05 Injection | Runtime data remains a checked-in JSON string of fixed IDs and finite coordinates. SVG path data is built only from generated numbers; legend text is HTML-escaped. The optional ImageMagick fallback uses a fixed executable and argument list with `shell=False`. There is no runtime fetch, SQL, dynamic code evaluation, or player-authored markup. |
| A06 Insecure Design | The compatibility fixture freezes identity, all 74 land edges, and all seven routes. Every coast and shared edge is transformed through the same continuous mesh. Generation rejects folded/fragile triangles, mesh overlap, continent overlap, partition mismatch, graph drift, unsafe markers, slivers, and disconnected graphs. |
| A07 Authentication Failures | Authentication and pairing code are outside the changed files and unchanged. |
| A08 Software or Data Integrity Failures | The fixture hash is pinned in code; deterministic generation emits layout, geometry, compatibility, and graph hashes. `--check` compares exact bytes, while independent tests reconstruct all source partitions and meshes and compare every emitted polygon and shared-border edge. Publisher signing and distribution verification remain outside scope. |
| A09 Security Logging and Alerting Failures | No runtime logging, redaction, monitoring, or alerting path changed. Authoring failures name the violated invariant without including secrets. Operational monitoring remains outside scope. |
| A10 Mishandling of Exceptional Conditions | Authoring fails closed on malformed meshes, out-of-bounds or overlapping land, coverage error, identity/route/graph drift, invalid geometry, unsafe labels, area imbalance, and stale output. The renderer propagates generator or ImageMagick failure rather than emitting a passing checkpoint. |

Security review also confirmed that the scoped diff changes no package or
lockfile, service definition, credential path, runtime input surface, or
network behavior. `git diff --check` passes. Browser/native hardening,
installed-device behavior, real LAN policy, inherited dependency advisories,
artifact signing, and release approval remain explicitly open.
