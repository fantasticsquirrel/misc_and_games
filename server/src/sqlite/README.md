# Android SQLite authority store

This adapter runs the existing identity, lobby, match and approval services with Node's built-in `node:sqlite` API. Ubuntu production continues to create a `pg.Pool` with its existing configuration.

`new SqlitePool(absoluteAppPrivateFile)` initializes a versioned schema, requires WAL / `synchronous=FULL` / foreign keys, and prepares the fixed statement catalogue. The native host must supply an app-private directory and protect the file and WAL/SHM sidecars. Before using the database call `await pool.bindIdentity(fingerprint)` with the host identity fingerprint derived by the local controller. A different vault cannot adopt this database; readiness remains false until the current instance binds it.

A client owns the entire queue lease until `release()`, including BEGIN through COMMIT/ROLLBACK. This permits reviewed removal of PostgreSQL row/advisory locks for a single Android database owner. The owner never exposes raw SQL, the database path, or identity binding on its LAN API. Releasing an unfinished transaction rolls it back; an uncertain COMMIT/discard or serious storage error stops further work until restart. `end()` drains leases and closes the connection.

`statements.ts` contains exact PostgreSQL source strings and reviewed SQLite equivalents. Unknown statements fail closed. There is no permissive SQL rewriting, inferred table access, or query fallback. When changing shared services, update the appropriate mapping and its integration tests. Timestamp-string parameters are explicitly marked; ordinary strings are never interpreted as dates. Canonical timestamps use six fractional digits so cursor ordering retains the wire format precision. JSON, booleans and date result columns are decoded to the service contract.

`schema.ts` starts at version 1 with the seven existing PostgreSQL schema stages flattened for SQLite, plus the local identity marker. Future changes require an explicit SQLite versioned migration; PostgreSQL migration files are not executed against SQLite.

Tests in `server/test/sqlite-adapter.test.ts` cover service parity, receipts, actor/viewer privacy, rematches, approval cancellation, real Capture AI, identity binding, unknown SQL, queue/release behavior, plain-text preservation, catalogue coverage, and WAL recovery after process SIGKILL. Process-death recovery is not a hardware power-cut test or Android device verification.
