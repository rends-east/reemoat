-- What POST /tasks was asked under an idempotency key, so the same key makes nothing twice.
CREATE TABLE task_keys (
  workspace_id text NOT NULL,
  author       text NOT NULL,
  key          text NOT NULL,
  task_id      text NOT NULL REFERENCES tasks (id) ON DELETE CASCADE,
  PRIMARY KEY (workspace_id, author, key)
);
CREATE INDEX task_keys_task ON task_keys (task_id);
