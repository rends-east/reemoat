CREATE TABLE squads (
  id           text PRIMARY KEY,
  ord          bigserial NOT NULL,
  workspace_id text NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  name         text NOT NULL,
  description  text NOT NULL DEFAULT '',
  instructions text NOT NULL DEFAULT '',
  routing      text NOT NULL DEFAULT 'leader',
  leader_id    text NOT NULL,
  created_by   text NOT NULL,
  created_at   bigint NOT NULL,
  archived_at  bigint
);
CREATE INDEX squads_workspace ON squads (workspace_id, ord);

CREATE TABLE squad_members (
  squad_id  text NOT NULL REFERENCES squads (id) ON DELETE CASCADE,
  ord       bigserial NOT NULL,
  type      text NOT NULL,
  member_id text NOT NULL,
  role      text NOT NULL DEFAULT '',
  PRIMARY KEY (squad_id, type, member_id)
);

-- Passes between members in direct routing; `broken` ones no longer count towards a pair's rounds.
CREATE TABLE squad_handoffs (
  id           bigserial PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  task_id      text NOT NULL REFERENCES tasks (id) ON DELETE CASCADE,
  from_agent   text NOT NULL,
  to_agent     text NOT NULL,
  comment_id   text NOT NULL,
  at           bigint NOT NULL,
  broken       boolean NOT NULL DEFAULT false
);
CREATE INDEX squad_handoffs_task ON squad_handoffs (task_id, id);

ALTER TABLE tasks ADD COLUMN squad_id text;
CREATE INDEX tasks_squad ON tasks (squad_id) WHERE squad_id IS NOT NULL;
ALTER TABLE autopilots ADD COLUMN squad_id text;
ALTER TABLE runs ADD COLUMN squad_id text;
-- 'leader' or 'member': what the run was queued as, then what it was claimed as.
ALTER TABLE runs ADD COLUMN squad_role text;
ALTER TABLE runs ADD COLUMN silent boolean NOT NULL DEFAULT false;
