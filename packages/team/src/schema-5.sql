-- A draft names no task; a comment's file names its task too. The bytes are in the store under the id.
CREATE TABLE files (
  id           text PRIMARY KEY,
  ord          bigserial NOT NULL,
  workspace_id text NOT NULL REFERENCES workspaces (id),
  task_id      text REFERENCES tasks (id),
  comment_id   text,
  name         text NOT NULL,
  size         bigint NOT NULL,
  type         text NOT NULL,
  width        integer,
  height       integer,
  by_type      text NOT NULL,
  by_id        text NOT NULL,
  created_at   bigint NOT NULL
);
CREATE INDEX files_task ON files (task_id, ord);
CREATE INDEX files_comment ON files (comment_id) WHERE comment_id IS NOT NULL;
CREATE INDEX files_workspace ON files (workspace_id);
CREATE INDEX files_draft ON files (created_at) WHERE task_id IS NULL;
