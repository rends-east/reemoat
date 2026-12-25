ALTER TABLE workspaces ADD COLUMN child_done boolean NOT NULL DEFAULT true;

ALTER TABLE tasks
  ADD COLUMN priority text NOT NULL DEFAULT 'none',
  ADD COLUMN person_id text,
  ADD COLUMN parent_id text REFERENCES tasks (id),
  ADD COLUMN stage integer,
  ADD COLUMN start_on text,
  ADD COLUMN due_on text,
  -- Lower is higher in its column.
  ADD COLUMN position double precision NOT NULL DEFAULT 0,
  -- When the line saying its subtasks no longer start its agent was last written.
  ADD COLUMN paused_at bigint;
-- The board keeps the order it had: newest on top.
UPDATE tasks SET position = -number;
CREATE INDEX tasks_column ON tasks (workspace_id, status, position);
CREATE INDEX tasks_parent ON tasks (parent_id) WHERE parent_id IS NOT NULL;

ALTER TABLE runs ADD COLUMN cause text NOT NULL DEFAULT 'assign';
UPDATE runs SET cause = CASE WHEN retry_of IS NOT NULL THEN 'retry' WHEN trigger_id IS NOT NULL THEN 'comment' ELSE 'assign' END;

CREATE TABLE task_blockers (
  ord          bigserial NOT NULL,
  workspace_id text NOT NULL REFERENCES workspaces (id),
  task_id      text NOT NULL REFERENCES tasks (id),
  blocker_id   text NOT NULL REFERENCES tasks (id),
  PRIMARY KEY (task_id, blocker_id)
);
CREATE INDEX task_blockers_blocker ON task_blockers (blocker_id);

CREATE TABLE labels (
  id           text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces (id),
  name         text NOT NULL,
  folded       text NOT NULL,
  color        text NOT NULL,
  created_at   bigint NOT NULL,
  UNIQUE (workspace_id, folded)
);

CREATE TABLE task_labels (
  workspace_id text NOT NULL REFERENCES workspaces (id),
  task_id      text NOT NULL REFERENCES tasks (id),
  label_id     text NOT NULL REFERENCES labels (id),
  PRIMARY KEY (task_id, label_id)
);
CREATE INDEX task_labels_label ON task_labels (label_id);

-- Each time a parent's agent was started for its subtasks, to hold them to so many an hour.
CREATE TABLE child_starts (
  workspace_id text NOT NULL REFERENCES workspaces (id),
  task_id      text NOT NULL REFERENCES tasks (id),
  at           bigint NOT NULL
);
CREATE INDEX child_starts_task ON child_starts (task_id, at);
