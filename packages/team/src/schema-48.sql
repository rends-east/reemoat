ALTER TABLE agents ALTER COLUMN cwd DROP NOT NULL;
-- What the machine's last hello said.
ALTER TABLE machines ADD COLUMN places boolean NOT NULL DEFAULT false;
ALTER TABLE runs ADD COLUMN repositories json;
CREATE TABLE project_places (
  id           text PRIMARY KEY,
  ord          bigserial NOT NULL,
  workspace_id text NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  project_id   text NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  machine_id   text NOT NULL REFERENCES machines (id) ON DELETE CASCADE,
  path         text NOT NULL,
  mode         text NOT NULL,
  label        text NOT NULL,
  created_at   bigint NOT NULL,
  UNIQUE (project_id, machine_id)
);
