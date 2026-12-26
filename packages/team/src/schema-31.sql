-- When a bot's first message arrived; a bot that has heard something already is not waiting.
ALTER TABLE bots ADD COLUMN first_message_at bigint;
UPDATE bots b SET first_message_at = (SELECT min(i.at) FROM bot_incoming i WHERE i.bot_id = b.id);
ALTER TABLE bot_talks ADD COLUMN since bigint NOT NULL DEFAULT 0;
CREATE TABLE bot_unlinks (
  bot_id  text NOT NULL REFERENCES bots (id) ON DELETE CASCADE,
  account text NOT NULL,
  at      bigint NOT NULL,
  PRIMARY KEY (bot_id, account)
);

-- A row about a project has no task: task_id holds the project's id, and project_id says so.
ALTER TABLE inbox ADD COLUMN project_id text;
ALTER TABLE notices ADD COLUMN project_id text;

ALTER TABLE task_keys ADD COLUMN created_at bigint NOT NULL DEFAULT (extract(epoch FROM now()) * 1000)::bigint;

CREATE TABLE invitation_sends (
  workspace_id text NOT NULL,
  actor        text NOT NULL,
  email        text NOT NULL,
  at           bigint NOT NULL
);
CREATE INDEX invitation_sends_actor ON invitation_sends (actor, at);
CREATE INDEX invitation_sends_workspace ON invitation_sends (workspace_id, at);
CREATE INDEX invitation_sends_email ON invitation_sends (email, at);

ALTER TABLE people ADD COLUMN deleted boolean NOT NULL DEFAULT false;
-- Accounts identity says are deleted, until everything of theirs here has gone.
CREATE TABLE account_erasures (
  user_id text PRIMARY KEY,
  at      bigint NOT NULL
);

CREATE TABLE workspace_avatars (
  workspace_id text PRIMARY KEY REFERENCES workspaces (id) ON DELETE CASCADE,
  type         text NOT NULL,
  etag         text NOT NULL,
  bytes        bytea NOT NULL
);
