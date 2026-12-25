CREATE TABLE people (
  id             text PRIMARY KEY,
  name           text NOT NULL,
  email          text,
  email_verified boolean NOT NULL,
  updated_at     bigint NOT NULL
);
CREATE INDEX people_email ON people (email);

-- Nullable here: the step fills them for the workspaces already there, then forbids null.
ALTER TABLE workspaces
  ADD COLUMN slug text,
  ADD COLUMN prefix text,
  ADD COLUMN description text NOT NULL DEFAULT '',
  ADD COLUMN context text NOT NULL DEFAULT '';
CREATE UNIQUE INDEX workspaces_slug ON workspaces (slug);

-- Null while not pinned; the newest pin lists first.
ALTER TABLE members ADD COLUMN pinned_at bigint;

CREATE TABLE projects (
  id           text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces (id),
  name         text NOT NULL,
  access       text NOT NULL,
  created_by   text NOT NULL,
  created_at   bigint NOT NULL
);
CREATE INDEX projects_workspace ON projects (workspace_id);

CREATE TABLE project_people (
  project_id text NOT NULL REFERENCES projects (id),
  user_id    text NOT NULL,
  added_at   bigint NOT NULL,
  PRIMARY KEY (project_id, user_id)
);
CREATE INDEX project_people_user ON project_people (user_id);

ALTER TABLE tasks ADD COLUMN project_id text REFERENCES projects (id);

CREATE TABLE invitations (
  id           text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces (id),
  email        text NOT NULL,
  role         text NOT NULL,
  projects     json,
  -- Who held the address when it was made.
  invitee      text,
  invited_by   text NOT NULL,
  state        text NOT NULL,
  accepted_by  text,
  created_at   bigint NOT NULL,
  expires_at   bigint NOT NULL
);
CREATE UNIQUE INDEX invitations_waiting ON invitations (workspace_id, email) WHERE state = 'pending';
CREATE INDEX invitations_email ON invitations (email);

CREATE TABLE links (
  code         text PRIMARY KEY,
  workspace_id text NOT NULL UNIQUE REFERENCES workspaces (id),
  role         text NOT NULL,
  created_by   text NOT NULL,
  created_at   bigint NOT NULL,
  expires_at   bigint,
  uses_left    integer
);

ALTER TABLE agents ADD COLUMN archived boolean NOT NULL DEFAULT false;

ALTER TABLE runs ADD COLUMN started_by text;
UPDATE runs SET started_by = tasks.created_by FROM tasks WHERE tasks.id = runs.task_id;
ALTER TABLE runs ALTER COLUMN started_by SET NOT NULL;

-- What says who may read the row.
ALTER TABLE feed ADD COLUMN meta json;
