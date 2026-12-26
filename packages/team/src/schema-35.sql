CREATE TABLE project_folders (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces (id),
  parent_id text REFERENCES project_folders (id),
  name text NOT NULL,
  created_at bigint NOT NULL
);
CREATE INDEX project_folders_workspace ON project_folders (workspace_id);
ALTER TABLE projects ADD COLUMN folder_id text REFERENCES project_folders (id);
