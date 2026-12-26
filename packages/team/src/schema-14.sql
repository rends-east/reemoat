ALTER TABLE agents ADD COLUMN description text NOT NULL DEFAULT '';
ALTER TABLE agents ADD COLUMN avatar_emoji text;
ALTER TABLE agents ADD COLUMN starters json NOT NULL DEFAULT '[]';
ALTER TABLE agents ADD COLUMN model text;
ALTER TABLE agents ADD COLUMN effort text;
-- Sealed where the server has a key; null for none.
ALTER TABLE agents ADD COLUMN args text;
ALTER TABLE agents ADD COLUMN env text;
ALTER TABLE agents ADD COLUMN env_revision integer NOT NULL DEFAULT 1;
ALTER TABLE agents ADD COLUMN access_mode text NOT NULL DEFAULT 'public_to';
ALTER TABLE agents ADD COLUMN access_targets json NOT NULL DEFAULT '[{"type":"workspace"}]';
ALTER TABLE agents ADD COLUMN tool_details text NOT NULL DEFAULT 'everyone';
ALTER TABLE agents ADD COLUMN updated_at bigint;
UPDATE agents SET updated_at = created_at;

CREATE TABLE agent_avatars (
  agent_id text PRIMARY KEY REFERENCES agents (id) ON DELETE CASCADE,
  type     text NOT NULL,
  etag     text NOT NULL,
  bytes    bytea NOT NULL
);

CREATE TABLE agent_audit (
  id           bigserial PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  agent_id     text NOT NULL,
  user_id      text NOT NULL,
  action       text NOT NULL,
  keys         json NOT NULL,
  at           bigint NOT NULL
);

CREATE INDEX runs_agent ON runs (agent_id, ord);

ALTER TABLE machines ADD COLUMN settings boolean NOT NULL DEFAULT false;
ALTER TABLE machines ADD COLUMN lost_at bigint;
