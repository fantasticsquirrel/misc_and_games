BEGIN;

ALTER TABLE room_members DROP CONSTRAINT IF EXISTS room_members_role_check;
ALTER TABLE room_members ADD CONSTRAINT room_members_role_check CHECK (role IN ('host', 'member', 'viewer'));
ALTER TABLE room_members DROP CONSTRAINT IF EXISTS room_members_viewer_not_ready;
ALTER TABLE room_members ADD CONSTRAINT room_members_viewer_not_ready CHECK (role <> 'viewer' OR NOT ready);

INSERT INTO server_schema_migrations (name) VALUES ('006_viewer_membership.sql') ON CONFLICT DO NOTHING;
COMMIT;
