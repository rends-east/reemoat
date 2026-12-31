ALTER TABLE workspaces ADD COLUMN chain_limit integer NOT NULL DEFAULT 10;
ALTER TABLE agents ADD COLUMN max_runs integer NOT NULL DEFAULT 6;

ALTER TABLE tasks ADD COLUMN person_mark bigint NOT NULL DEFAULT 0;

ALTER TABLE runs
  ADD COLUMN trigger_id text,
  ADD COLUMN plan text[] NOT NULL DEFAULT '{}',
  ADD COLUMN thread text,
  ADD COLUMN try integer NOT NULL DEFAULT 1,
  ADD COLUMN retry_of text,
  ADD COLUMN chain integer NOT NULL DEFAULT 1,
  ADD COLUMN not_before bigint,
  ADD COLUMN token_hash text,
  ADD COLUMN by_run text,
  ADD COLUMN wake boolean NOT NULL DEFAULT false,
  ADD COLUMN resume_from text,
  ADD COLUMN fresh boolean NOT NULL DEFAULT false;
CREATE INDEX runs_token ON runs (token_hash) WHERE token_hash IS NOT NULL;

CREATE TABLE comments (
  id           text PRIMARY KEY,
  ord          bigserial NOT NULL,
  workspace_id text NOT NULL REFERENCES workspaces (id),
  task_id      text NOT NULL REFERENCES tasks (id),
  parent_id    text,
  top_id       text NOT NULL,
  author_type  text NOT NULL,
  author_id    text NOT NULL,
  kind         text NOT NULL,
  text         text NOT NULL,
  mentions     json NOT NULL,
  run_id       text,
  revision     integer NOT NULL DEFAULT 1,
  created_at   bigint NOT NULL,
  edited_at    bigint,
  resolved_at  bigint,
  resolved_by  text,
  deleted      boolean NOT NULL DEFAULT false,
  system       json
);
CREATE INDEX comments_task ON comments (task_id, ord);
CREATE INDEX comments_parent ON comments (parent_id);
CREATE INDEX comments_run ON comments (run_id) WHERE run_id IS NOT NULL;

CREATE TABLE comment_keys (
  workspace_id text NOT NULL REFERENCES workspaces (id),
  author       text NOT NULL,
  key          text NOT NULL,
  comment_id   text NOT NULL,
  task_id      text NOT NULL,
  parent_id    text,
  kind         text NOT NULL,
  created_at   bigint NOT NULL,
  PRIMARY KEY (workspace_id, author, key)
);

CREATE TABLE held (
  ord          bigserial NOT NULL,
  workspace_id text NOT NULL REFERENCES workspaces (id),
  run_id       text NOT NULL,
  agent_id     text NOT NULL,
  comment_id   text NOT NULL,
  PRIMARY KEY (run_id, comment_id)
);

CREATE TABLE wakes (
  workspace_id text NOT NULL REFERENCES workspaces (id),
  task_id      text NOT NULL,
  agent_id     text NOT NULL,
  n            integer NOT NULL,
  PRIMARY KEY (task_id, agent_id)
);

CREATE TABLE history (
  id           text PRIMARY KEY,
  ord          bigserial NOT NULL,
  workspace_id text NOT NULL REFERENCES workspaces (id),
  task_id      text NOT NULL REFERENCES tasks (id),
  at           bigint NOT NULL,
  kind         text NOT NULL,
  actor_type   text NOT NULL,
  actor_id     text NOT NULL,
  data         json NOT NULL
);
CREATE INDEX history_task ON history (task_id, ord);
