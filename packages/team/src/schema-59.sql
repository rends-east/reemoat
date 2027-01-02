ALTER TABLE agents ADD COLUMN owner_id text;
UPDATE agents a SET owner_id = h.owner_id FROM machines h WHERE h.id = a.machine_id;
ALTER TABLE agents ALTER COLUMN owner_id SET NOT NULL;
CREATE INDEX agents_owner ON agents (workspace_id, owner_id);

CREATE TABLE machine_shares (
  workspace_id text NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  machine_id   text NOT NULL REFERENCES machines (id) ON DELETE CASCADE,
  mode         text NOT NULL CHECK (mode IN ('everyone', 'people')),
  user_ids     text[] NOT NULL DEFAULT '{}',
  PRIMARY KEY (workspace_id, machine_id)
);

ALTER TABLE app_account_agents ADD COLUMN machine_owner text;
UPDATE app_account_agents g SET machine_owner = h.owner_id FROM agents a JOIN machines h ON h.id = a.machine_id WHERE a.id = g.agent_id;
