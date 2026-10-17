# Little Game Hub household LAN installer

**Paired upgrade required:** this recovery/usability source uses wire protocol 2. Install matching reviewed app and server builds together; a protocol-1 app/server is rejected before pairing or gameplay. Existing game rules and saved-state schemas remain version 1. Until a matching native build is signed and tested, a new server bundle is a test artifact, not a server-only household upgrade.

This is a reviewable **developer prerelease**, not a production release. It optionally enables Chess and Checkers between devices on one private household LAN; it does not provide internet matchmaking, a cloud relay, or a public server.

## Capture the Globe: build a current bundle

**The historical download below contains Chess and Checkers only. It cannot host Capture the Globe and does not contain the recovery/usability work.** The merged source includes Capture; a source merge does not update an existing tarball or APK.

Build the current reviewed checkout with `./deploy/lan-server/make-bundle.sh ./artifacts`, then verify the generated checksum. The builder validates all three production game modules and the exact migration ledger; the extracted `payload/runtime/runtime-games.json` must include `capture-globe.conquest.v1`. Current bundles also include `payload/docs/QUICKSTART.md` and list their games/migrations in `payload/release.json`. The archive is a developer prerelease, not a signed production release. See [first-run and recovery help](../../docs/multiplayer/QUICKSTART.md).

No current signed Capture Android APK or replacement published LAN archive is claimed by this source change. Retain the previous archive for historical provenance; do not rename it as a Capture release.

## Historical Chess/Checkers download

These historical files are on `main`:

- [little-game-hub-lan-0.1.14-926a301e4981a871.tar.gz](https://raw.githubusercontent.com/fantasticsquirrel/misc_and_games/main/installers/lan/little-game-hub-lan-0.1.14-926a301e4981a871.tar.gz)
- [little-game-hub-lan-0.1.14-926a301e4981a871.tar.gz.sha256](https://raw.githubusercontent.com/fantasticsquirrel/misc_and_games/main/installers/lan/little-game-hub-lan-0.1.14-926a301e4981a871.tar.gz.sha256)

Expected archive SHA-256:

```text
5f760bd5a503e57cde648efb27f89f1583381b44c21a8678c89d48c8d9a62bfa
```

The archive is stored as regular repository content with no Git LFS filter; it is not a Git LFS pointer. The checksum detects transfer corruption; it is not a publisher signature or a substitute for reviewing the source revision and delivery channel.

## Supported guided installation

The supported automatic-prerequisite path is **Ubuntu 24.04 amd64 with systemd** on a real machine with one unambiguous hardware-backed RFC1918 IPv4 interface and default route. Containers, VMs, VPN/default virtual interfaces, public or ambiguous addresses, and changed host/network identity fail closed. Other Ubuntu/Debian systemd hosts must have the documented prerequisites installed manually; see [`deploy/lan-server/README.md`](../../deploy/lan-server/README.md).

Download both files into the same directory, then run exactly:

```sh
sha256sum --check little-game-hub-lan-0.1.14-926a301e4981a871.tar.gz.sha256
tar -xzf little-game-hub-lan-0.1.14-926a301e4981a871.tar.gz
cd little-game-hub-lan
sudo ./Install install --provision-prerequisites
```

Review the detected interface, address/subnet, gateway, endpoint, and persistent-data path before accepting deployment. If packages are missing, the installer shows a separate `PROVISION` prompt. Entering that exact confirmation authorizes changes to the target's package database and installation of only the documented Ubuntu packages. Deployment `--yes` does **not** authorize prerequisite provisioning, and there is no force/unsafe network override.

Prerequisite provisioning requires network access to the official Ubuntu `archive.ubuntu.com` and `security.ubuntu.com` noble repositories. It uses an isolated APT source list and the Ubuntu archive signing key; configured third-party repositories are not consulted. The archive already contains Node 22.22.0 and the application runtime dependencies, so no host Node/npm or target `npm install` is needed. The bundle is runtime-offline-complete, not an offline Ubuntu package mirror.

## Provenance and verification

The archive was built from clean committed source revision `1a83c166fb22e9dc2e51e8ba09861a35eb14e87a`. Its embedded release ID is `0.1.14-926a301e4981a871`; the suffix identifies the complete launcher and payload. The later repository revision that adds this already-built artifact and documentation will necessarily be different. That publication revision must not be described as the bundle's source revision, and neither revision by itself constitutes release approval.

Delivery review on 2026-10-12 established:

- the portable checksum passes and the repository copy is byte-identical to the reviewed delivery;
- all 244 embedded manifest entries pass SHA-256 verification, the manifest covers every extracted regular file other than itself, and the archive contains no symlinks or unsafe absolute/parent paths;
- the extracted `Install` is byte-identical to `deploy/lan-server/Install` at the recorded source revision;
- a recursive scan covered all 245 extracted regular files, including 193 files in bundled dependencies. It found no credential-like filenames, private-key headers, npm auth configuration, or provider credentials in source/configuration. Heuristic-only matches were confined to manifest-covered upstream parser/runtime code and README examples; matched values were suppressed from evidence.

The runtime creates fresh TLS and credential-hash keys only on the target during the first install. No target credential is contained in this archive.

## Security and release gates

The following assessment applies the repository's required `SECURITY_OWASP_TOP10.md` checklist to this publication change and its existing installer boundary. “Reviewed” means suitable for feature-branch/main review; it does not mean production approval.

| Category | Actual assessment |
| --- | --- |
| A01 Broken Access Control | Reviewed: publishing the immutable files adds no route or authorization change. Existing server actions derive actors from locked sessions/seats, and pairing-code issuance remains local-admin-only. Installed-device and real-LAN authorization proof remains pending. |
| A02 Cryptographic Failures | Reviewed: the archive/manifest SHA-256 checks pass, no private key or credential was found, TLS keys are generated on the target, and the server requires HTTPS with pin/IP-SAN checks. The download checksum is not a signature; installed-device trust proof remains pending. |
| A03 Injection | Reviewed: no application source changed. The installer uses bounded/quoted arguments and fixed package/service paths, does not use `curl | sh`, and the fake-host integration suite covers hostile path/state cases. Real-host proof remains pending. |
| A04 Insecure Design | Reviewed with gates: prerequisite package mutation requires consent separate from deployment; host/network ambiguity and unsafe override paths fail closed; update rollback and data preservation are tested. Clean-machine and physical-network failure modes remain unproved. |
| A05 Security Misconfiguration | Reviewed with gates: the installer owns two hardened services, keeps PostgreSQL on a private Unix socket, verifies HTTPS readiness, and does not modify firewall/router/proxy settings. Actual firewall, router, IPv6 posture, systemd lifecycle, and unintended-subnet denial remain target-host gates. |
| A06 Vulnerable and Outdated Components | **Open release gate:** the fresh lockfile audit reports 47 propagated high findings and 0 critical/moderate findings, reducing to two reviewed advisories with no patched release: [`braces@3.0.3` GHSA-vfj7-8cjw-p6xm](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm), a stack-exhaustion denial of service in Node build/test tooling, and [`node-forge@1.4.0` GHSA-86w9-cpqp-85rv](https://github.com/advisories/GHSA-86w9-cpqp-85rv), incomplete RSA PKCS#1 v1.5 signature verification in Expo tooling. A second restricted-runner audit request failed closed on unavailable registry DNS and did not replace or waive the successful evidence. Neither leaf is in the server runtime dependency closure, but neither is waived. |
| A07 Identification and Authentication Failures | Reviewed: five-minute single-use pairing, expiring/revocable sessions, scoped credentials, and resume/revoke behavior are covered by existing tests. No credential or identity was changed or published. Physical two-device authentication remains pending. |
| A08 Software and Data Integrity Failures | Reviewed: the exact transfer hash, complete embedded manifest, clean source revision, locked dependency closure, official Node archive verification, immutable root-owned releases, migration checks, and rollback form the integrity boundary. There is still no publisher signature, CI/CD attestation, or production-release approval. |
| A09 Security Logging and Monitoring Failures | Reviewed with gates: scan and verification evidence records paths/counts without secret values, and existing security-log tests cover redaction. Centralized protected logs and alerting remain deployment work. |
| A10 Server-Side Request Forgery | Reviewed: the server has no outbound fetch/webhook/plugin-loading feature. Optional provisioning reaches only fixed official Ubuntu mirrors through APT; operators cannot supply a download URL. Real network egress/firewall inspection remains pending. |

Do not call this production-ready. Still required are two installed Android devices, intended-LAN success and unintended/VPN/guest denial, on-device wrong-pin/expired/wrong-SAN and background/resume/cancel checks, internet-disconnected play, actual host firewall/router inspection, clean-machine account/systemd/PostgreSQL lifecycle and rollback, encrypted off-host backup/restore rehearsal, monitoring/load evidence, resolution of the two dependency advisories, signing, deployment, and release approval.
