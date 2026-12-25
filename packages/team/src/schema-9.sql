CREATE TABLE chats (
  id           text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces (id),
  number       integer NOT NULL,
  agent_id     text NOT NULL REFERENCES agents (id),
  user_id      text NOT NULL,
  title        text NOT NULL DEFAULT '',
  status       text NOT NULL DEFAULT 'active',
  created_at   bigint NOT NULL,
  last_at      bigint NOT NULL,
  read_place   bigint NOT NULL DEFAULT 0
);
CREATE INDEX chats_person ON chats (workspace_id, user_id, last_at);
ALTER TABLE workspaces ADD COLUMN chat_seq integer NOT NULL DEFAULT 0;

-- `ord` is the order of sending; `place` the order in the feed, taken when a message enters it.
CREATE SEQUENCE message_place;
CREATE TABLE messages (
  id           text PRIMARY KEY,
  ord          bigserial NOT NULL,
  place        bigint,
  workspace_id text NOT NULL REFERENCES workspaces (id),
  chat_id      text NOT NULL REFERENCES chats (id),
  author       text NOT NULL,
  kind         text NOT NULL,
  text         text NOT NULL,
  run_id       text,
  error        json,
  at           bigint NOT NULL,
  edited_at    bigint,
  key          text,
  said         text
);
CREATE INDEX messages_chat ON messages (chat_id, place);
CREATE UNIQUE INDEX messages_key ON messages (chat_id, key) WHERE key IS NOT NULL;

CREATE TABLE drafts (
  id           text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces (id),
  chat_id      text NOT NULL REFERENCES chats (id),
  text         text NOT NULL,
  created_at   bigint NOT NULL
);

ALTER TABLE runs ALTER COLUMN task_id DROP NOT NULL;
ALTER TABLE runs ADD COLUMN chat_id text REFERENCES chats (id), ADD COLUMN message_id text, ADD COLUMN stopped boolean NOT NULL DEFAULT false;
ALTER TABLE runs ADD CONSTRAINT runs_of_one CHECK ((task_id IS NULL) <> (chat_id IS NULL));
CREATE INDEX runs_chat ON runs (chat_id) WHERE chat_id IS NOT NULL;

-- A chat's file is attached to a message or a draft; `run_id` marks one its agent means to send.
ALTER TABLE files ADD COLUMN chat_id text REFERENCES chats (id), ADD COLUMN message_id text, ADD COLUMN run_id text;
CREATE INDEX files_chat ON files (chat_id) WHERE chat_id IS NOT NULL;

ALTER TABLE machines ADD COLUMN chats boolean NOT NULL DEFAULT false;
