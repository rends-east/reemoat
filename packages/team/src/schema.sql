CREATE TABLE workspaces (
  id         text PRIMARY KEY,
  name       text NOT NULL,
  created_at bigint NOT NULL,
  -- Counters taken under this row's lock, which is what leaves no gap and no repeat.
  feed_seq   bigint NOT NULL DEFAULT 0,
  task_seq   integer NOT NULL DEFAULT 0
);

CREATE TABLE members (
  workspace_id text NOT NULL REFERENCES workspaces (id),
  user_id      text NOT NULL,
  role         text NOT NULL,
  created_at   bigint NOT NULL,
  PRIMARY KEY (workspace_id, user_id)
);
CREATE INDEX members_user ON members (user_id);

CREATE TABLE machines (
  id        text PRIMARY KEY,
  name      text NOT NULL,
  owner_id  text NOT NULL,
  harnesses json NOT NULL,
  seen_at   bigint NOT NULL
);

CREATE TABLE agents (
  id           text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces (id),
  name         text NOT NULL,
  machine_id   text NOT NULL REFERENCES machines (id),
  harness      text NOT NULL,
  cwd          text NOT NULL,
  instructions text NOT NULL,
  created_by   text NOT NULL,
  created_at   bigint NOT NULL
);
CREATE INDEX agents_workspace ON agents (workspace_id);

CREATE TABLE tasks (
  id           text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces (id),
  number       integer NOT NULL,
  title        text NOT NULL,
  description  text NOT NULL,
  status       text NOT NULL,
  agent_id     text REFERENCES agents (id),
  created_by   text NOT NULL,
  created_at   bigint NOT NULL,
  updated_at   bigint NOT NULL,
  UNIQUE (workspace_id, number)
);

CREATE TABLE runs (
  id           text PRIMARY KEY,
  ord          bigserial NOT NULL,
  workspace_id text NOT NULL REFERENCES workspaces (id),
  task_id      text NOT NULL REFERENCES tasks (id),
  agent_id     text NOT NULL REFERENCES agents (id),
  machine_id   text NOT NULL,
  status       text NOT NULL,
  attempt      integer NOT NULL DEFAULT 1,
  cancelling   boolean NOT NULL DEFAULT false,
  queued_at    bigint NOT NULL,
  claimed_at   bigint,
  started_at   bigint,
  finished_at  bigint,
  text         text,
  error_code   text,
  error_message text,
  session_id   text,
  last_event   integer NOT NULL DEFAULT 0
);
CREATE INDEX runs_task ON runs (task_id, ord);
CREATE INDEX runs_open ON runs (machine_id, ord) WHERE status IN ('queued', 'claimed', 'running');

CREATE TABLE run_events (
  run_id text NOT NULL REFERENCES runs (id),
  seq    integer NOT NULL,
  at     bigint NOT NULL,
  kind   text NOT NULL,
  data   json NOT NULL,
  PRIMARY KEY (run_id, seq)
);

CREATE TABLE feed (
  workspace_id text NOT NULL REFERENCES workspaces (id),
  seq          bigint NOT NULL,
  kind         text NOT NULL,
  data         json NOT NULL,
  PRIMARY KEY (workspace_id, seq)
);
