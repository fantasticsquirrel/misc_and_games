# Inactive deployment templates

These files are reviewable installation inputs only. Nothing in this directory installs, enables, starts, reloads, or otherwise changes a service, listener, account, firewall, gateway, reverse proxy, database, or credential.

Replace every `@@...@@` placeholder in a staging copy, review it against [`docs/multiplayer/OPERATIONS.md`](../../docs/multiplayer/OPERATIONS.md), and perform the physical LAN/firewall/device gates before an operator separately authorizes installation or activation. `production.json.example` is intentionally non-secret and must not be used unchanged.

The service template invokes only the fail-closed production CLI. Its explicit acknowledgement is a command-line literal, not an environment fallback. The unit permits `AF_INET` for the validated IPv4 listener and `AF_UNIX` for the private PostgreSQL socket; it does not permit IPv6 sockets. It contains no port publishing, firewall, proxy, credential generation, or database-service dependency action.
