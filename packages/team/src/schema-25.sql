CREATE TABLE checkins (
  project_id   text PRIMARY KEY REFERENCES projects (id) ON DELETE CASCADE,
  workspace_id text NOT NULL REFERENCES workspaces (id),
  enabled      boolean NOT NULL DEFAULT false,
  seconds      integer NOT NULL DEFAULT 14400,
  daily        json,
  quiet        json,
  instructions text NOT NULL DEFAULT '',
  chat_id      text,
  user_id      text,
  agent_id     text,
  pause_reason text,
  next_at      bigint,
  last_message text,
  last_at      bigint,
  last_outcome text,
  last_note    text,
  summary      text,
  ok_mark      bigint,
  active_at    bigint NOT NULL DEFAULT 0,
  described_at bigint NOT NULL DEFAULT 0
);
CREATE INDEX checkins_due ON checkins (next_at) WHERE enabled AND pause_reason IS NULL;

ALTER TABLE runs ADD COLUMN lead_project text, ADD COLUMN silent_note text, ADD COLUMN read_mark bigint;
