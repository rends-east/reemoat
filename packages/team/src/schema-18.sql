CREATE TABLE servers (
  id             text PRIMARY KEY,
  workspace_id   text NOT NULL REFERENCES workspaces (id),
  -- Set for an agent's own; null is the workspace's library.
  agent_id       text REFERENCES agents (id) ON DELETE CASCADE,
  name           text NOT NULL,
  kind           text NOT NULL,
  command        text,
  args           json,
  -- Sealed, and the names alone beside them.
  env            text,
  env_keys       text[] NOT NULL DEFAULT '{}',
  url            text,
  headers        text,
  header_keys    text[] NOT NULL DEFAULT '{}',
  -- Rises with what would run or be reached: consent is given to one number of it.
  content        integer NOT NULL DEFAULT 1,
  created_by     text NOT NULL,
  created_at     bigint NOT NULL,
  updated_at     bigint NOT NULL
);
CREATE UNIQUE INDEX servers_name ON servers (workspace_id, COALESCE(agent_id, ''), lower(name));

CREATE TABLE agent_servers (
  workspace_id text NOT NULL REFERENCES workspaces (id),
  agent_id     text NOT NULL REFERENCES agents (id) ON DELETE CASCADE,
  server_id    text NOT NULL REFERENCES servers (id) ON DELETE CASCADE,
  enabled      boolean NOT NULL DEFAULT true,
  accepted     integer,
  accepted_by  text,
  PRIMARY KEY (agent_id, server_id)
);
CREATE INDEX agent_servers_server ON agent_servers (server_id);
