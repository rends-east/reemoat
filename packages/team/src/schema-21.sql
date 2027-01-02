CREATE TABLE git_installations (
  id               text PRIMARY KEY,
  workspace_id     text NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  installation_id  bigint NOT NULL,
  account          text NOT NULL,
  account_type     text NOT NULL,
  avatar_url       text NOT NULL,
  created_at       bigint NOT NULL,
  connected_by     text,
  last_delivery_at bigint,
  last_polled_at   bigint,
  problem          text,
  blocked_until    bigint,
  too_many         boolean NOT NULL DEFAULT false,
  UNIQUE (workspace_id, installation_id)
);
CREATE INDEX git_installations_number ON git_installations (installation_id);

CREATE TABLE git_installation_repos (
  connection_id text NOT NULL REFERENCES git_installations (id) ON DELETE CASCADE,
  repo          text NOT NULL,
  etag          text,
  mark          bigint,
  due_at        bigint NOT NULL DEFAULT 0,
  problem       text,
  PRIMARY KEY (connection_id, repo)
);

CREATE TABLE git_rechecks (
  installation_id bigint PRIMARY KEY,
  due_at          bigint NOT NULL,
  tries           integer NOT NULL DEFAULT 0
);

CREATE TABLE git_checks (
  connection_id text NOT NULL REFERENCES git_connections (id) ON DELETE CASCADE,
  repo_key      text NOT NULL,
  sha           text NOT NULL,
  name          text NOT NULL,
  result        text NOT NULL,
  rank          bigint NOT NULL,
  at            bigint NOT NULL,
  PRIMARY KEY (connection_id, repo_key, sha, name)
);
