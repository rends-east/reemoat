ALTER TABLE machines ADD COLUMN says boolean NOT NULL DEFAULT false;

ALTER TABLE chats ADD COLUMN pinned_at bigint;
ALTER TABLE chats ADD COLUMN project_id text REFERENCES projects (id) ON DELETE SET NULL;
ALTER TABLE chats ADD COLUMN session_from bigint;

-- `turn` overrides `ord` for a message moved in the queue; `now_run` is the turn it is being passed into, `into_run` the one that took it.
ALTER TABLE messages ADD COLUMN turn double precision;
ALTER TABLE messages ADD COLUMN now_run text;
ALTER TABLE messages ADD COLUMN now_at bigint;
ALTER TABLE messages ADD COLUMN into_run text;
ALTER TABLE messages ADD COLUMN pinned_at bigint;
ALTER TABLE messages ADD COLUMN quoted_id text;
ALTER TABLE messages ADD COLUMN why json;
ALTER TABLE drafts ADD COLUMN quoted_id text;

CREATE TABLE pinned_agents (
  workspace_id text NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  user_id      text NOT NULL,
  agent_id     text NOT NULL,
  at           bigint NOT NULL,
  PRIMARY KEY (workspace_id, user_id, agent_id)
);

CREATE TABLE chat_wakeups (
  id           text PRIMARY KEY,
  ord          bigserial NOT NULL,
  workspace_id text NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  chat_id      text NOT NULL REFERENCES chats (id) ON DELETE CASCADE,
  agent_id     text NOT NULL,
  created_by   text NOT NULL,
  by_run       text,
  title        text NOT NULL,
  instruction  text NOT NULL,
  asked        text NOT NULL DEFAULT '',
  kind         text NOT NULL,
  seconds      bigint,
  cron         text,
  timezone     text,
  condition    json,
  next_at      bigint,
  deadline     bigint,
  checks       integer NOT NULL DEFAULT 0,
  state        text NOT NULL DEFAULT 'active',
  reason       text,
  note         text,
  run_id       text,
  created_at   bigint NOT NULL,
  ended_at     bigint
);
CREATE INDEX chat_wakeups_chat ON chat_wakeups (chat_id, ord);
CREATE INDEX chat_wakeups_due ON chat_wakeups (next_at) WHERE state = 'active';

CREATE TABLE quick_actions (
  id           text PRIMARY KEY,
  ord          bigserial NOT NULL,
  workspace_id text NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  owner_id     text NOT NULL,
  visibility   text NOT NULL,
  title        text NOT NULL,
  description  text NOT NULL,
  text         text NOT NULL,
  target_type  text,
  target_id    text,
  status       text NOT NULL DEFAULT 'active',
  position     double precision NOT NULL,
  uses         integer NOT NULL DEFAULT 0,
  used_at      bigint,
  created_at   bigint NOT NULL
);
CREATE INDEX quick_actions_workspace ON quick_actions (workspace_id, position);
