CREATE TABLE skills (
  id           text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces (id),
  name         text NOT NULL,
  description  text NOT NULL,
  body         text NOT NULL,
  visibility   text NOT NULL,
  -- Who else sees one of `members`; never its creator.
  people       text[] NOT NULL DEFAULT '{}',
  source       json NOT NULL,
  created_by   text NOT NULL,
  revision     integer NOT NULL DEFAULT 1,
  -- Rises with what an agent would read: consent is given to one number of it.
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
  -- The skill's content number this snapshot was, which a link's `accepted` names.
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
  -- The content number last accepted, and by which owner of the agent's machine.
  accepted     integer,
  accepted_by  text,
  PRIMARY KEY (agent_id, skill_id)
);
CREATE INDEX agent_skills_skill ON agent_skills (skill_id);

-- A row of an agent holds its id in `task_id` as well as in `agent_id`.
ALTER TABLE inbox ADD COLUMN agent_id text;
ALTER TABLE notices ADD COLUMN agent_id text;

ALTER TABLE machines ADD COLUMN extensions boolean NOT NULL DEFAULT false;
-- What the claim named, and what the machine says it wrote.
ALTER TABLE runs ADD COLUMN skills json;
ALTER TABLE runs ADD COLUMN given json;
