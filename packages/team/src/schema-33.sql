ALTER TABLE tasks ADD COLUMN text_revision integer NOT NULL DEFAULT 1;
ALTER TABLE tasks ADD COLUMN from_comment text;
CREATE INDEX tasks_from_comment ON tasks (from_comment) WHERE from_comment IS NOT NULL;

ALTER TABLE comments ADD COLUMN question json;
ALTER TABLE messages ADD COLUMN question json;

ALTER TABLE runs ADD COLUMN quick json;
ALTER TABLE runs ADD COLUMN moved_to text;
ALTER TABLE runs ADD COLUMN log_cleared_at bigint;
ALTER TABLE runs ADD COLUMN log_cleared_by text;
ALTER TABLE runs DROP CONSTRAINT runs_of_one;
ALTER TABLE runs ADD CONSTRAINT runs_of_one CHECK (num_nonnulls(task_id, chat_id, doc_id) = 1 OR (num_nonnulls(task_id, chat_id, doc_id) = 0 AND (fire_id IS NOT NULL OR quick IS NOT NULL)));

CREATE TABLE reactions (
  workspace_id text NOT NULL REFERENCES workspaces (id),
  task_id      text REFERENCES tasks (id) ON DELETE CASCADE,
  comment_id   text REFERENCES comments (id) ON DELETE CASCADE,
  by_type      text NOT NULL,
  by_id        text NOT NULL,
  emoji        text NOT NULL,
  at           bigint NOT NULL,
  ord          bigserial NOT NULL,
  CHECK (num_nonnulls(task_id, comment_id) = 1)
);
CREATE UNIQUE INDEX reactions_task ON reactions (task_id, by_type, by_id, emoji) WHERE task_id IS NOT NULL;
CREATE UNIQUE INDEX reactions_comment ON reactions (comment_id, by_type, by_id, emoji) WHERE comment_id IS NOT NULL;

CREATE TABLE project_followers (
  workspace_id text NOT NULL REFERENCES workspaces (id),
  project_id   text NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  user_id      text NOT NULL,
  PRIMARY KEY (project_id, user_id)
);
