ALTER TABLE workspaces ADD COLUMN quiet json;
ALTER TABLE workspaces ADD COLUMN fire_seq integer NOT NULL DEFAULT 0;
ALTER TABLE machines ADD COLUMN automations boolean NOT NULL DEFAULT false;

CREATE TABLE autopilots (
  id           text PRIMARY KEY,
  ord          bigserial NOT NULL,
  workspace_id text NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  title        text NOT NULL,
  prompt       text NOT NULL,
  project_id   text REFERENCES projects (id) ON DELETE SET NULL,
  agent_id     text NOT NULL,
  mode         text NOT NULL,
  status       text NOT NULL DEFAULT 'active',
  pause_reason text,
  quiet        json,
  task_title   text,
  subscribers  text[] NOT NULL DEFAULT '{}',
  created_by   text NOT NULL,
  created_at   bigint NOT NULL,
  last_run_at  bigint,
  revision     integer NOT NULL DEFAULT 1
);
CREATE INDEX autopilots_workspace ON autopilots (workspace_id, ord);

CREATE TABLE autopilot_collaborators (
  autopilot_id text NOT NULL REFERENCES autopilots (id) ON DELETE CASCADE,
  user_id      text NOT NULL,
  added_by     text NOT NULL,
  added_at     bigint NOT NULL,
  PRIMARY KEY (autopilot_id, user_id)
);

CREATE TABLE triggers (
  id           text PRIMARY KEY,
  ord          bigserial NOT NULL,
  workspace_id text NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  autopilot_id text NOT NULL REFERENCES autopilots (id) ON DELETE CASCADE,
  kind         text NOT NULL,
  label        text NOT NULL DEFAULT '',
  enabled      boolean NOT NULL DEFAULT true,
  created_by   text NOT NULL,
  created_at   bigint NOT NULL,
  cron         text,
  timezone     text,
  next_run_at  bigint,
  -- A time inside quiet hours waits here for the window's end.
  held_until   bigint,
  retry_at     bigint,
  retry_planned bigint,
  tries        integer NOT NULL DEFAULT 0,
  source       text,
  filters      json,
  key          text UNIQUE,
  secret       text
);
CREATE INDEX triggers_autopilot ON triggers (autopilot_id, ord);
CREATE INDEX triggers_due ON triggers (next_run_at) WHERE kind = 'schedule' AND enabled;

CREATE TABLE firings (
  id           text PRIMARY KEY,
  ord          bigserial NOT NULL,
  workspace_id text NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  autopilot_id text NOT NULL REFERENCES autopilots (id) ON DELETE CASCADE,
  trigger_id   text REFERENCES triggers (id) ON DELETE SET NULL,
  source       text NOT NULL,
  status       text NOT NULL,
  task_id      text,
  run_id       text,
  planned_at   bigint,
  started_at   bigint NOT NULL,
  finished_at  bigint,
  code         text,
  reason       text,
  result       text,
  payload      json,
  initiator    text NOT NULL,
  by_person    boolean NOT NULL DEFAULT false,
  number       integer NOT NULL,
  title        text NOT NULL,
  key          text
);
CREATE UNIQUE INDEX firings_planned ON firings (trigger_id, planned_at);
CREATE INDEX firings_autopilot ON firings (autopilot_id, ord);
CREATE INDEX firings_started ON firings (autopilot_id, started_at);
CREATE INDEX firings_task ON firings (task_id) WHERE task_id IS NOT NULL;
CREATE INDEX firings_key ON firings (autopilot_id, key) WHERE key IS NOT NULL;

CREATE TABLE deliveries (
  id           text PRIMARY KEY,
  ord          bigserial NOT NULL,
  workspace_id text NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  autopilot_id text NOT NULL REFERENCES autopilots (id) ON DELETE CASCADE,
  trigger_id   text NOT NULL REFERENCES triggers (id) ON DELETE CASCADE,
  status       text NOT NULL,
  code         text,
  event        text NOT NULL,
  at           bigint NOT NULL,
  fire_id      text,
  replay_of    text,
  headers      json,
  body         json,
  key          text
);
CREATE UNIQUE INDEX deliveries_key ON deliveries (trigger_id, key) WHERE key IS NOT NULL AND status IN ('dispatched', 'ignored');
CREATE INDEX deliveries_autopilot ON deliveries (autopilot_id, ord);
CREATE INDEX deliveries_recent ON deliveries (trigger_id, at);
CREATE INDEX deliveries_held ON deliveries (at) WHERE body IS NOT NULL OR headers IS NOT NULL;

CREATE TABLE wakeups (
  id              text PRIMARY KEY,
  ord             bigserial NOT NULL,
  workspace_id    text NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  task_id         text NOT NULL REFERENCES tasks (id) ON DELETE CASCADE,
  agent_id        text NOT NULL,
  instruction     text NOT NULL,
  kind            text NOT NULL,
  at              bigint,
  seconds         bigint,
  cron            text,
  timezone        text,
  events          text[],
  filter          json,
  condition       json,
  repeat          boolean NOT NULL,
  deadline        bigint,
  deadline_seconds bigint,
  on_deadline     text,
  max_fires       integer,
  fires           integer NOT NULL DEFAULT 0,
  thread_id       text,
  created_by      text NOT NULL,
  by_run          text,
  created_at      bigint NOT NULL,
  -- Counting starts here; an enable or a replace moves it.
  since           bigint NOT NULL,
  edited_at       bigint NOT NULL,
  enabled         boolean NOT NULL DEFAULT true,
  paused_reason   text,
  disabled_at     bigint,
  disabled_by     text,
  disabled_reason text,
  expired_at      bigint,
  next_at         bigint,
  held            boolean NOT NULL DEFAULT false,
  problem         text,
  revision        integer NOT NULL DEFAULT 1
);
CREATE INDEX wakeups_task ON wakeups (task_id, ord);
CREATE INDEX wakeups_due ON wakeups (next_at) WHERE enabled;
CREATE INDEX wakeups_workspace ON wakeups (workspace_id, ord);

-- What woke a rule: waiting while `run_id` is null, else carried by that run; rows of one kind are one row.
CREATE TABLE wakeup_events (
  id         bigserial PRIMARY KEY,
  wakeup_id  text NOT NULL REFERENCES wakeups (id) ON DELETE CASCADE,
  run_id     text,
  kind       text NOT NULL,
  at         bigint NOT NULL,
  actor_type text NOT NULL,
  actor_id   text NOT NULL,
  ref        text,
  n          integer NOT NULL DEFAULT 1,
  chain      integer NOT NULL DEFAULT 1,
  rules      text[] NOT NULL DEFAULT '{}'
);
CREATE INDEX wakeup_events_rule ON wakeup_events (wakeup_id, run_id);
CREATE INDEX wakeup_events_run ON wakeup_events (run_id) WHERE run_id IS NOT NULL;

CREATE TABLE wakeup_runs (
  wakeup_id text NOT NULL REFERENCES wakeups (id) ON DELETE CASCADE,
  run_id    text NOT NULL,
  joined    boolean NOT NULL,
  counted   boolean NOT NULL,
  cause     text NOT NULL,
  at        bigint NOT NULL,
  note      text,
  PRIMARY KEY (wakeup_id, run_id)
);
CREATE INDEX wakeup_runs_run ON wakeup_runs (run_id);

ALTER TABLE runs ADD COLUMN fire_id text;
ALTER TABLE runs ADD COLUMN wakeup_id text;
-- The rules a chain of wake-ups has passed through.
ALTER TABLE runs ADD COLUMN rules text[] NOT NULL DEFAULT '{}';
-- The status last told to the wake-ups, so that one change is one event.
ALTER TABLE runs ADD COLUMN woke_status text;
ALTER TABLE runs DROP CONSTRAINT runs_of_one;
ALTER TABLE runs ADD CONSTRAINT runs_of_one CHECK (num_nonnulls(task_id, chat_id, doc_id) = 1 OR (num_nonnulls(task_id, chat_id, doc_id) = 0 AND fire_id IS NOT NULL));
CREATE INDEX runs_fire ON runs (fire_id) WHERE fire_id IS NOT NULL;

-- A row of an autopilot holds its id in `task_id` as well as in `autopilot_id`.
ALTER TABLE inbox ADD COLUMN autopilot_id text;
ALTER TABLE notices ADD COLUMN autopilot_id text;
