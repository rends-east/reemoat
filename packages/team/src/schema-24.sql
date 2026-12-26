CREATE TABLE processes (
  workspace_id text NOT NULL REFERENCES workspaces (id),
  -- `default` for the workspace's own, stored from its first change.
  id           text NOT NULL,
  name         text NOT NULL,
  folded       text NOT NULL,
  description  text NOT NULL,
  owner_id     text,
  revision     integer NOT NULL,
  steps        jsonb NOT NULL,
  ord          bigserial,
  PRIMARY KEY (workspace_id, id)
);
CREATE UNIQUE INDEX processes_name ON processes (workspace_id, folded);

ALTER TABLE projects ADD COLUMN process_id text;
-- The status a task's run was queued for, and who wrote the step that handed it on.
ALTER TABLE runs ADD COLUMN step text, ADD COLUMN set_by text;
