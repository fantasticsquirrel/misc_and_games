BEGIN;

CREATE TABLE IF NOT EXISTS server_schema_migrations (
  name varchar(64) PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

INSERT INTO server_schema_migrations (name)
VALUES ('001_phase_b.sql'), ('002_match_lifecycle.sql'), ('003_operations_readiness.sql')
ON CONFLICT (name) DO NOTHING;

COMMIT;
