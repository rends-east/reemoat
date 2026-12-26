CREATE TABLE doc_folders (
  id              text PRIMARY KEY,
  workspace_id    text NOT NULL REFERENCES workspaces (id),
  parent_id       text REFERENCES doc_folders (id),
  name            text NOT NULL,
  position        integer,
  visibility      text NOT NULL,
  owner_id        text,
  created_by_type text NOT NULL,
  created_by_id   text NOT NULL,
  created_at      bigint NOT NULL,
  updated_at      bigint NOT NULL
);
CREATE INDEX doc_folders_workspace ON doc_folders (workspace_id);
CREATE INDEX doc_folders_parent ON doc_folders (parent_id) WHERE parent_id IS NOT NULL;

CREATE TABLE docs (
  id              text PRIMARY KEY,
  workspace_id    text NOT NULL REFERENCES workspaces (id),
  number          integer NOT NULL,
  folder_id       text REFERENCES doc_folders (id),
  title           text NOT NULL,
  content         text NOT NULL,
  position        integer,
  revision        integer NOT NULL DEFAULT 0,
  versions        integer NOT NULL DEFAULT 0,
  visibility      text NOT NULL,
  owner_id        text,
  created_by_type text NOT NULL,
  created_by_id   text NOT NULL,
  created_at      bigint NOT NULL,
  updated_by_type text NOT NULL,
  updated_by_id   text NOT NULL,
  updated_at      bigint NOT NULL,
  -- A person's last comment here, numbered as runs are: chains of agents start over after it.
  person_mark     bigint NOT NULL DEFAULT 0,
  UNIQUE (workspace_id, number)
);
CREATE INDEX docs_folder ON docs (folder_id) WHERE folder_id IS NOT NULL;

CREATE TABLE doc_versions (
  doc_id       text NOT NULL REFERENCES docs (id),
  number       integer NOT NULL,
  title        text NOT NULL,
  content      text NOT NULL,
  by_type      text NOT NULL,
  by_id        text NOT NULL,
  contributors json NOT NULL,
  message      text NOT NULL,
  action       text NOT NULL,
  from_number  integer,
  run_id       text,
  task_id      text,
  thread_id    text,
  thread_quote text,
  created_at   bigint NOT NULL,
  updated_at   bigint NOT NULL,
  PRIMARY KEY (doc_id, number)
);

CREATE TABLE doc_comments (
  id           text PRIMARY KEY,
  ord          bigserial NOT NULL,
  workspace_id text NOT NULL REFERENCES workspaces (id),
  doc_id       text NOT NULL REFERENCES docs (id),
  parent_id    text,
  reply_to     text,
  by_type      text NOT NULL,
  by_id        text NOT NULL,
  text         text NOT NULL,
  quote        text,
  prefix       text,
  suffix       text,
  run_id       text,
  created_at   bigint NOT NULL,
  resolved_at  bigint,
  resolved_by  text
);
CREATE INDEX doc_comments_doc ON doc_comments (doc_id, ord);
CREATE INDEX doc_comments_thread ON doc_comments (parent_id) WHERE parent_id IS NOT NULL;

ALTER TABLE workspaces ADD COLUMN doc_seq integer NOT NULL DEFAULT 0;
ALTER TABLE machines ADD COLUMN docs boolean NOT NULL DEFAULT false;
-- A document's picture or file: attached to nothing and never swept.
ALTER TABLE files ADD COLUMN kept boolean NOT NULL DEFAULT false;

-- No foreign key: a run outlives its document.
ALTER TABLE runs ADD COLUMN doc_id text;
ALTER TABLE runs DROP CONSTRAINT runs_of_one;
ALTER TABLE runs ADD CONSTRAINT runs_of_one CHECK (num_nonnulls(task_id, chat_id, doc_id) = 1);
CREATE INDEX runs_doc ON runs (doc_id, ord) WHERE doc_id IS NOT NULL;
CREATE INDEX runs_slot ON runs ((COALESCE(task_id, chat_id, doc_id)), agent_id);

-- A row of a document holds its id in `task_id` as well as in `doc_id`.
ALTER TABLE inbox DROP CONSTRAINT inbox_task_id_fkey;
ALTER TABLE inbox ADD COLUMN doc_id text;
ALTER TABLE notices DROP CONSTRAINT notices_task_id_fkey;
ALTER TABLE notices ADD COLUMN doc_id text;
