CREATE TABLE task_views (
  id           text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  owner_id     text NOT NULL,
  name         text NOT NULL,
  scope        text NOT NULL,
  project_id   text,
  qualifier    text,
  visibility   text NOT NULL,
  revision     integer NOT NULL DEFAULT 1,
  definition   json NOT NULL,
  created_at   bigint NOT NULL,
  updated_at   bigint NOT NULL
);
CREATE INDEX task_views_owner ON task_views (workspace_id, owner_id);
CREATE INDEX task_views_project ON task_views (project_id) WHERE project_id IS NOT NULL;

CREATE TABLE view_preferences (
  workspace_id text NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  user_id      text NOT NULL,
  data         json NOT NULL,
  PRIMARY KEY (workspace_id, user_id)
);

CREATE TABLE pins (
  workspace_id text NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  user_id      text NOT NULL,
  type         text NOT NULL,
  target_id    text NOT NULL,
  position     integer NOT NULL,
  PRIMARY KEY (workspace_id, user_id, type, target_id)
);
CREATE INDEX pins_target ON pins (workspace_id, type, target_id);

ALTER TABLE comments ADD COLUMN pinned_at bigint;
ALTER TABLE comments ADD COLUMN pinned_by text;
