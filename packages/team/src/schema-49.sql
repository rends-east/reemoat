ALTER TABLE agents ADD COLUMN builder boolean NOT NULL DEFAULT false;
ALTER TABLE chats ADD COLUMN builder boolean NOT NULL DEFAULT false;
-- What the machine's last hello said.
ALTER TABLE machines ADD COLUMN builder boolean NOT NULL DEFAULT false;
CREATE TABLE builder_sessions (
  id           text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  user_id      text NOT NULL,
  agent_id     text NOT NULL REFERENCES agents (id) ON DELETE CASCADE,
  chat_id      text NOT NULL REFERENCES chats (id) ON DELETE CASCADE,
  draft        json,
  created_at   bigint NOT NULL,
  updated_at   bigint NOT NULL
);
CREATE INDEX builder_sessions_person ON builder_sessions (workspace_id, user_id, updated_at);
CREATE UNIQUE INDEX builder_sessions_chat ON builder_sessions (chat_id);
