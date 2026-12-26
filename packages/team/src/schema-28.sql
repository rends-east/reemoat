-- The server as a tool server for programs outside: registered programs, consents, their tokens and the log of calls. Secrets and tokens are kept hashed.
CREATE TABLE mcp_clients (
  id            text PRIMARY KEY,
  name          text NOT NULL,
  redirect_uris json NOT NULL,
  auth_method   text NOT NULL,
  secret_hash   text,
  created_at    bigint NOT NULL,
  used_at       bigint
);

CREATE TABLE mcp_codes (
  hash         text PRIMARY KEY,
  client_id    text NOT NULL REFERENCES mcp_clients (id) ON DELETE CASCADE,
  workspace_id text NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  user_id      text NOT NULL,
  can_write    boolean NOT NULL,
  redirect_uri text NOT NULL,
  challenge    text NOT NULL,
  resource     text,
  expires_at   bigint NOT NULL
);

CREATE TABLE mcp_grants (
  id           text PRIMARY KEY,
  client_id    text NOT NULL REFERENCES mcp_clients (id) ON DELETE CASCADE,
  workspace_id text NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  user_id      text NOT NULL,
  -- As the program claimed it.
  client_name  text NOT NULL,
  can_write    boolean NOT NULL,
  resource     text,
  created_at   bigint NOT NULL,
  used_at      bigint,
  revoked_at   bigint
);
CREATE INDEX mcp_grants_person ON mcp_grants (user_id, workspace_id);

CREATE TABLE mcp_tokens (
  hash       text PRIMARY KEY,
  grant_id   text NOT NULL REFERENCES mcp_grants (id) ON DELETE CASCADE,
  kind       text NOT NULL,
  expires_at bigint NOT NULL,
  -- Of a refresh token used once: when, and what its successors were made with.
  burnt_at   bigint,
  salt       text
);
CREATE INDEX mcp_tokens_grant ON mcp_tokens (grant_id);

CREATE TABLE mcp_log (
  id           bigserial PRIMARY KEY,
  workspace_id text REFERENCES workspaces (id) ON DELETE CASCADE,
  user_id      text NOT NULL,
  client       text NOT NULL,
  tool         text NOT NULL,
  writes       boolean NOT NULL,
  outcome      text NOT NULL,
  at           bigint NOT NULL,
  target       text
);
CREATE INDEX mcp_log_person ON mcp_log (user_id, id);
CREATE INDEX mcp_log_workspace ON mcp_log (workspace_id, id);

-- The program a comment or a history line was made through; null for the page and the command line.
ALTER TABLE comments ADD COLUMN via text;
ALTER TABLE history ADD COLUMN via text;
