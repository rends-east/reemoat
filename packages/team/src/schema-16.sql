CREATE TABLE skills (
  id           text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces (id),
  name         text NOT NULL,
  description  text NOT NULL,
  body         text NOT NULL,
  visibility   text NOT NULL,
  people       text[] NOT NULL DEFAULT '{}',
  source       json NOT NULL,
  created_by   text NOT NULL,
  revision     integer NOT NULL DEFAULT 1,
  content      integer NOT NULL DEFAULT 1,
  created_at   bigint NOT NULL,
  updated_at   bigint NOT NULL,
  UNIQUE (workspace_id, name)
);

CREATE TABLE skill_files (
  id       text PRIMARY KEY,
  skill_id text NOT NULL REFERENCES skills (id) ON DELETE CASCADE,
  path     text NOT NULL,
  content  text NOT NULL,
  UNIQUE (skill_id, path)
);

CREATE TABLE skill_versions (
  skill_id    text NOT NULL REFERENCES skills (id) ON DELETE CASCADE,
  number      integer NOT NULL,
  content     integer NOT NULL,
  action      text NOT NULL,
  from_number integer,
  by_id       text NOT NULL,
  at          bigint NOT NULL,
  name        text NOT NULL,
  description text NOT NULL,
  body        text NOT NULL,
  files       json NOT NULL,
  PRIMARY KEY (skill_id, number)
);

CREATE TABLE agent_skills (
  workspace_id text NOT NULL REFERENCES workspaces (id),
  agent_id     text NOT NULL REFERENCES agents (id) ON DELETE CASCADE,
  skill_id     text NOT NULL REFERENCES skills (id) ON DELETE CASCADE,
  enabled      boolean NOT NULL DEFAULT true,
  accepted     integer,
  accepted_by  text,
  PRIMARY KEY (agent_id, skill_id)
);
CREATE INDEX agent_skills_skill ON agent_skills (skill_id);

ALTER TABLE inbox ADD COLUMN agent_id text;
ALTER TABLE notices ADD COLUMN agent_id text;

ALTER TABLE machines ADD COLUMN extensions boolean NOT NULL DEFAULT false;
ALTER TABLE runs ADD COLUMN skills json;
ALTER TABLE runs ADD COLUMN given json;
