ALTER TABLE machines ADD COLUMN launches boolean NOT NULL DEFAULT false;

-- What a machine says is running for a task; `key` is the machine's own name for it.
CREATE TABLE launches (
  id           text PRIMARY KEY,
  machine_id   text NOT NULL,
  key          text NOT NULL,
  workspace_id text NOT NULL,
  task_id      text NOT NULL REFERENCES tasks (id) ON DELETE CASCADE,
  run_id       text NOT NULL,
  source       text NOT NULL,
  kind         text NOT NULL,
  repo         text NOT NULL,
  name         text NOT NULL,
  label        text NOT NULL,
  url          text NOT NULL,
  port         integer,
  state        text NOT NULL,
  detail       text NOT NULL,
  excerpt      text NOT NULL,
  started_at   bigint NOT NULL,
  expires_at   bigint,
  ended_at     bigint,
  UNIQUE (machine_id, key)
);
CREATE INDEX launches_task ON launches (task_id);

CREATE TABLE launch_declared (
  task_id      text NOT NULL REFERENCES tasks (id) ON DELETE CASCADE,
  machine_id   text NOT NULL,
  workspace_id text NOT NULL,
  run_id       text NOT NULL,
  items        json NOT NULL,
  reported_at  bigint NOT NULL,
  PRIMARY KEY (task_id, machine_id)
);

CREATE TABLE launch_commands (
  id           text PRIMARY KEY,
  workspace_id text NOT NULL,
  task_id      text NOT NULL REFERENCES tasks (id) ON DELETE CASCADE,
  machine_id   text NOT NULL,
  action       text NOT NULL,
  launch_id    text,
  run_id       text NOT NULL,
  repo         text NOT NULL,
  name         text NOT NULL,
  actor_type   text NOT NULL,
  actor_id     text NOT NULL,
  created_at   bigint NOT NULL,
  taken_at     bigint,
  completed_at bigint,
  ok           boolean,
  error        text NOT NULL DEFAULT '',
  output       text
);
CREATE INDEX launch_commands_task ON launch_commands (task_id, created_at);
