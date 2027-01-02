CREATE TABLE waits (
  comment_id   text PRIMARY KEY REFERENCES comments (id) ON DELETE CASCADE,
  workspace_id text NOT NULL,
  task_id      text NOT NULL,
  top_id       text NOT NULL,
  held         json NOT NULL,
  struck       text[] NOT NULL,
  closed       boolean NOT NULL,
  at           bigint NOT NULL
);
CREATE INDEX waits_task ON waits (task_id, top_id);
CREATE INDEX waits_workspace ON waits (workspace_id);

CREATE TABLE wait_people (
  comment_id  text NOT NULL REFERENCES waits (comment_id) ON DELETE CASCADE,
  person_id   text NOT NULL,
  place       integer NOT NULL,
  answered_at bigint,
  answer_id   text,
  PRIMARY KEY (comment_id, person_id)
);

ALTER TABLE runs ADD COLUMN heard text[] NOT NULL DEFAULT '{}';
