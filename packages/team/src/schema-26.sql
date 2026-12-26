-- Apps: a remote tool server people sign in to. Tokens, verifiers and client secrets are only ever sealed.
ALTER TABLE servers ADD COLUMN client_id text, ADD COLUMN client_secret text;
ALTER TABLE agent_servers ADD COLUMN scope text, ADD COLUMN level text;
-- A run that used a personal account: its session is gone on in by its initiator alone.
ALTER TABLE runs ADD COLUMN personal boolean NOT NULL DEFAULT false;
CREATE INDEX runs_personal ON runs (session_id) WHERE personal;

CREATE TABLE app_accounts (
  id           text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  server_id    text NOT NULL REFERENCES servers (id) ON DELETE CASCADE,
  scope        text NOT NULL,
  -- Null for the workspace's own.
  user_id      text,
  state        text NOT NULL,
  sealed       text,
  connected_at bigint NOT NULL,
  rules        json NOT NULL DEFAULT '{}'
);
CREATE UNIQUE INDEX app_accounts_one ON app_accounts (server_id, scope, COALESCE(user_id, ''));

CREATE TABLE app_account_agents (
  account_id text NOT NULL REFERENCES app_accounts (id) ON DELETE CASCADE,
  agent_id   text NOT NULL,
  -- Whose machine the agent was on when it was allowed; another owner is not allowed by it.
  owner_id   text NOT NULL,
  PRIMARY KEY (account_id, agent_id)
);

CREATE TABLE app_signins (
  id           text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  server_id    text NOT NULL REFERENCES servers (id) ON DELETE CASCADE,
  user_id      text NOT NULL,
  scope        text NOT NULL,
  state_hash   text NOT NULL,
  sealed       text NOT NULL,
  expires_at   bigint NOT NULL,
  used         boolean NOT NULL DEFAULT false
);
CREATE INDEX app_signins_state ON app_signins (state_hash);

CREATE TABLE app_requests (
  id           text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  server_id    text NOT NULL REFERENCES servers (id) ON DELETE CASCADE,
  run_id       text NOT NULL,
  agent_id     text NOT NULL,
  task_id      text,
  chat_id      text,
  initiator    text NOT NULL,
  scope        text NOT NULL,
  note         text NOT NULL DEFAULT '',
  state        text NOT NULL DEFAULT 'pending',
  reason       text NOT NULL DEFAULT '',
  -- The run that was started to carry on once it was answered.
  next_run     text,
  created_at   bigint NOT NULL,
  expires_at   bigint NOT NULL,
  UNIQUE (run_id, server_id)
);
CREATE INDEX app_requests_pending ON app_requests (server_id) WHERE state = 'pending';

CREATE TABLE app_calls (
  id           bigserial PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  account_id   text,
  run_id       text NOT NULL,
  task_id      text,
  agent_id     text NOT NULL,
  server       text NOT NULL,
  tool         text NOT NULL,
  class        text NOT NULL,
  outcome      text NOT NULL,
  at           bigint NOT NULL
);
CREATE INDEX app_calls_account ON app_calls (account_id, id);
CREATE INDEX app_calls_task ON app_calls (task_id, id);
CREATE INDEX app_calls_at ON app_calls (at);

-- Sealed tokens of accounts given up, until their revocation has been tried once.
CREATE TABLE app_revocations (
  id           bigserial PRIMARY KEY,
  workspace_id text NOT NULL,
  account_id   text NOT NULL,
  sealed       text NOT NULL
);
