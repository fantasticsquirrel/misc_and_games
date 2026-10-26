BEGIN;

CREATE TABLE IF NOT EXISTS pairing_requests (
  id uuid PRIMARY KEY,
  proof_hash char(64) NOT NULL,
  source_hash char(64) NOT NULL,
  display_name varchar(40) NOT NULL,
  device_label varchar(64) NOT NULL,
  comparison_code char(6) NOT NULL UNIQUE CHECK (comparison_code ~ '^[0-9]{6}$'),
  status varchar(16) NOT NULL CHECK (status IN ('pending', 'approved', 'denied', 'cancelled', 'completed')),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  device_id uuid REFERENCES devices(id),
  CHECK ((status = 'completed') = (device_id IS NOT NULL) OR status = 'cancelled')
);
CREATE INDEX IF NOT EXISTS pairing_requests_expiry_idx ON pairing_requests(expires_at);

INSERT INTO server_schema_migrations (name) VALUES ('007_pairing_requests.sql') ON CONFLICT DO NOTHING;
COMMIT;
