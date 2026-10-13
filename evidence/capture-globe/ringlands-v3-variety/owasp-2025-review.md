# Scoped OWASP Top 10:2025 review

Scope: only the Ringlands v3 authoring, checked-in geometry, runtime registry,
new-match selection, and related tests/evidence. The category names follow the
[official OWASP Top 10:2025](https://top10.owasp.org/2025/0x00_2025-Introduction/).
This is source/test review, not penetration testing or release approval.

| Category | Scoped disposition |
| --- | --- |
| A01 Broken Access Control | No endpoint, role, authority, or projection rule was added. The LAN `mapId` stays inside the existing authenticated room-creation flow; authoritative module validation accepts only registered IDs. Existing actor/membership and private-projection checks remain unchanged. |
| A02 Security Misconfiguration | No service, port, CORS, header, TLS, environment, deployment, or hosting setting changed. The runtime map is a local checked-in artifact. |
| A03 Software Supply Chain Failures | No dependency or lockfile changed. Authoring uses the existing exact `shapely==2.1.2` build-time pin and deterministic byte/audit checks. A fresh `npm audit --json` reports 47 high affected-package records and 0 critical/moderate/low, still propagated through the inherited `braces` and `node-forge` chains. This is an open release gate, not a passing security result; no force-fix or unrelated migration was attempted. |
| A04 Cryptographic Failures | No cryptography, credential, secret, session, certificate, pinning, or transport implementation changed. No credential/service files were read or modified. |
| A05 Injection | Runtime parses a fixed checked-in JSON string of IDs and finite numbers. SVG paths are made only from those numbers. Authoring serializes with `allow_nan=false`; module map audit rejects non-finite/out-of-bounds geometry. No dynamic code, SQL, command execution, markup input, or runtime fetch was introduced. |
| A06 Insecure Design | A new versioned ID avoids changing existing persisted meanings. Shapely union/intersection proves exact partition coverage; land adjacency is derived from actual shared borders; sea routes are allow-listed and proved land-disconnected; module initialization fails closed for malformed maps. |
| A07 Authentication Failures | Authentication/pairing behavior is unchanged. New LAN selection sends only the registered v3 map ID through the existing authenticated flow. |
| A08 Software or Data Integrity Failures | Layout and geometry SHA-256 values are emitted; `--check` reproduces exact bytes. Independent tests reconstruct coverage, boundaries, routes, and polylabels. Save/card validators require the selected map's exact 48 territory IDs. Signing/distribution verification remains open. |
| A09 Security Logging and Alerting Failures | No logging, redaction, monitoring, or alerting path changed. Generator exceptions identify the failed invariant without secrets. Centralized protected monitoring remains an operations gate. |
| A10 Mishandling of Exceptional Conditions | Generation rejects invalid/touching components, overlaps, gaps, excess, exterior sites, unsafe labels, slivers, disconnected graphs, duplicate/land routes, and stale output. Runtime exact-key/state validation rejects unknown or corrupt map state; all maps are audited at module startup. |

Evidence limits: software Chromium does not prove native GPU/device behavior.
Loopback does not prove a real two-device LAN, subnet/firewall policy, or
credential custody. Seeded AI results do not prove fairness or strength. This
review does not authorize main merge, deployment, signing, distribution, or
release.
