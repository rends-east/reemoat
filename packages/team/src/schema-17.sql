ALTER TABLE workspaces ADD COLUMN repos json NOT NULL DEFAULT '[]';
ALTER TABLE workspaces ADD COLUMN github json NOT NULL DEFAULT '{"enabled":true,"autoLink":true,"sidebar":true,"mergeStatus":"done"}';

CREATE TABLE git_connections (
  id               text PRIMARY KEY,
  workspace_id     text NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  provider         text NOT NULL,
  instance_url     text NOT NULL,
  account          text NOT NULL,
  token            text NOT NULL,
  hook             text NOT NULL,
  created_at       bigint NOT NULL,
  last_delivery_at bigint,
  last_polled_at   bigint,
  problem          text,
  blocked_until    bigint,
  too_many         boolean NOT NULL DEFAULT false,
  UNIQUE (workspace_id, instance_url)
);

-- A repository a connection watches by asking.
CREATE TABLE git_repos (
  connection_id text NOT NULL REFERENCES git_connections (id) ON DELETE CASCADE,
  repo          text NOT NULL,
  etag          text,
  mark          bigint,
  due_at        bigint NOT NULL DEFAULT 0,
  problem       text,
  PRIMARY KEY (connection_id, repo)
);

CREATE TABLE pulls (
  id            text PRIMARY KEY,
  workspace_id  text NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  provider      text NOT NULL,
  host          text NOT NULL,
  repo          text NOT NULL,
  repo_key      text NOT NULL,
  number        integer NOT NULL,
  title         text NOT NULL,
  body          text NOT NULL,
  state         text NOT NULL,
  url           text NOT NULL,
  branch        text NOT NULL,
  head_sha      text NOT NULL,
  head_repo     text,
  author        text NOT NULL,
  created_at    bigint NOT NULL,
  updated_at    bigint NOT NULL,
  merged_at     bigint,
  closed_at     bigint,
  additions     integer NOT NULL DEFAULT 0,
  deletions     integer NOT NULL DEFAULT 0,
  changed_files integer NOT NULL DEFAULT 0,
  -- The connection or installation that keeps it.
  via           text,
  checks        json,
  mergeable     text,
  merge_state   text,
  snapshot_sha  text,
  snapshot_at   bigint,
  check_next    bigint,
  check_at      bigint,
  check_tries   integer NOT NULL DEFAULT 0,
  read_at       bigint,
  UNIQUE (workspace_id, host, repo_key, number)
);
CREATE INDEX pulls_due ON pulls (check_next) WHERE check_next IS NOT NULL;
CREATE INDEX pulls_open ON pulls (workspace_id) WHERE state IN ('open', 'draft');

CREATE TABLE pull_links (
  workspace_id text NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  task_id      text NOT NULL REFERENCES tasks (id) ON DELETE CASCADE,
  pull_id      text NOT NULL REFERENCES pulls (id) ON DELETE CASCADE,
  manual       boolean NOT NULL DEFAULT false,
  run          boolean NOT NULL DEFAULT false,
  at           bigint NOT NULL,
  PRIMARY KEY (task_id, pull_id)
);
CREATE INDEX pull_links_pull ON pull_links (pull_id);

CREATE TABLE pull_bans (
  task_id text NOT NULL REFERENCES tasks (id) ON DELETE CASCADE,
  pull_id text NOT NULL REFERENCES pulls (id) ON DELETE CASCADE,
  PRIMARY KEY (task_id, pull_id)
);

CREATE TABLE project_resources (
  id             text PRIMARY KEY,
  ord            bigserial NOT NULL,
  workspace_id   text NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  project_id     text NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  url            text NOT NULL,
  ref            text,
  default_branch text,
  sparse_paths   json,
  label          text,
  created_at     bigint NOT NULL
);
CREATE INDEX project_resources_project ON project_resources (project_id, ord);

ALTER TABLE tasks ADD COLUMN pr_auto_complete_disabled boolean NOT NULL DEFAULT false;
-- The head under review when the run was queued.
ALTER TABLE runs ADD COLUMN head text;
-- The check results a wake-up has already seen.
ALTER TABLE wakeups ADD COLUMN pr_seen json;
