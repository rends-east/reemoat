ALTER TABLE members ADD COLUMN seen_at bigint NOT NULL DEFAULT 0;

CREATE TABLE bots (
  id           text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces (id),
  kind         text NOT NULL,
  bot_key      text NOT NULL,
  agent_id     text NOT NULL REFERENCES agents (id) ON DELETE CASCADE,
  name         text NOT NULL DEFAULT '',
  handle       text NOT NULL DEFAULT '',
  secrets      text,
  status       text NOT NULL,
  -- Groups are on only while whoever turned them on still owns the agent's machine.
  groups_by    text,
  problem      text,
  link         text NOT NULL DEFAULT 'connecting',
  cursor       text,
  installed_by text NOT NULL,
  generation   integer NOT NULL DEFAULT 1,
  created_at   bigint NOT NULL
);
CREATE UNIQUE INDEX bots_key ON bots (kind, bot_key);
CREATE UNIQUE INDEX bots_agent ON bots (agent_id, kind);
CREATE INDEX bots_workspace ON bots (workspace_id);

CREATE TABLE bot_links (
  id           text PRIMARY KEY,
  bot_id       text NOT NULL REFERENCES bots (id) ON DELETE CASCADE,
  account      text NOT NULL,
  user_id      text NOT NULL,
  address      text NOT NULL,
  reply_to     text,
  account_name text NOT NULL DEFAULT '',
  at           bigint NOT NULL
);
CREATE UNIQUE INDEX bot_links_account ON bot_links (bot_id, account);

CREATE TABLE bot_codes (
  bot_id     text NOT NULL REFERENCES bots (id) ON DELETE CASCADE,
  user_id    text NOT NULL,
  hash       text NOT NULL,
  expires_at bigint NOT NULL,
  PRIMARY KEY (bot_id, user_id)
);

CREATE TABLE bot_talks (
  id           text PRIMARY KEY,
  bot_id       text NOT NULL REFERENCES bots (id) ON DELETE CASCADE,
  conversation text NOT NULL,
  thread       text NOT NULL,
  chat_id      text,
  grp          boolean NOT NULL,
  title        text NOT NULL DEFAULT '',
  count        integer NOT NULL DEFAULT 0,
  last_at      bigint NOT NULL
);
CREATE UNIQUE INDEX bot_talks_place ON bot_talks (bot_id, conversation, thread);
CREATE INDEX bot_talks_chat ON bot_talks (chat_id) WHERE chat_id IS NOT NULL;

-- What came in: its id for the repeat that may follow, and while `waiting` the words themselves.
CREATE TABLE bot_incoming (
  seq          bigserial PRIMARY KEY,
  bot_id       text NOT NULL REFERENCES bots (id) ON DELETE CASCADE,
  ext_id       text NOT NULL,
  account      text NOT NULL,
  conversation text NOT NULL,
  thread       text NOT NULL,
  at           bigint NOT NULL,
  state        text NOT NULL,
  reason       text,
  user_id      text,
  payload      json
);
CREATE UNIQUE INDEX bot_incoming_ext ON bot_incoming (bot_id, ext_id);
CREATE INDEX bot_incoming_waiting ON bot_incoming (bot_id, seq) WHERE state = 'waiting';
CREATE INDEX bot_incoming_account ON bot_incoming (bot_id, account, at);

CREATE TABLE bot_turns (
  message_id   text PRIMARY KEY,
  bot_id       text NOT NULL REFERENCES bots (id) ON DELETE CASCADE,
  chat_id      text NOT NULL,
  conversation text NOT NULL,
  thread       text NOT NULL,
  reply_to     text,
  grp          boolean NOT NULL,
  account      text NOT NULL,
  user_id      text NOT NULL,
  ext_id       text NOT NULL,
  sign         text,
  progress     text,
  at           bigint NOT NULL
);
CREATE INDEX bot_turns_place ON bot_turns (bot_id, conversation, at);

CREATE TABLE bot_outbox (
  id           bigserial PRIMARY KEY,
  answer       bigint,
  piece        integer NOT NULL DEFAULT 0,
  bot_id       text NOT NULL REFERENCES bots (id) ON DELETE CASCADE,
  turn         text,
  message_id   text,
  conversation text NOT NULL,
  thread       text NOT NULL,
  what         text NOT NULL,
  body         text,
  file_id      text,
  state        text NOT NULL,
  not_before   bigint NOT NULL DEFAULT 0,
  tries        integer NOT NULL DEFAULT 0,
  at           bigint NOT NULL
);
CREATE INDEX bot_outbox_queued ON bot_outbox (bot_id, id) WHERE state IN ('queued', 'sending');
CREATE INDEX bot_outbox_message ON bot_outbox (message_id) WHERE message_id IS NOT NULL;

ALTER TABLE messages ADD COLUMN sender_id text, ADD COLUMN via text;
ALTER TABLE chats ADD COLUMN bot_id text, ADD COLUMN bot_kind text, ADD COLUMN bot_group boolean NOT NULL DEFAULT false, ADD COLUMN context_from bigint, ADD COLUMN context_at bigint;
CREATE INDEX IF NOT EXISTS runs_message ON runs (message_id) WHERE message_id IS NOT NULL;
