-- People only: agents are neither subscribed nor told.
CREATE TABLE subscriptions (
  workspace_id text NOT NULL REFERENCES workspaces (id),
  task_id      text NOT NULL REFERENCES tasks (id),
  user_id      text NOT NULL,
  -- Null for who left without ever having followed.
  reason       text,
  unsubscribed boolean NOT NULL DEFAULT false,
  subtree      boolean NOT NULL DEFAULT false,
  PRIMARY KEY (task_id, user_id)
);
CREATE INDEX subscriptions_person ON subscriptions (workspace_id, user_id);

CREATE TABLE inbox (
  workspace_id  text NOT NULL REFERENCES workspaces (id),
  task_id       text NOT NULL REFERENCES tasks (id),
  user_id       text NOT NULL,
  unread        boolean NOT NULL DEFAULT true,
  archived_at   bigint,
  snoozed_until bigint,
  -- The newest notice when it was put to sleep, and when it was last read.
  snoozed_at    bigint NOT NULL DEFAULT 0,
  read_to       bigint NOT NULL DEFAULT 0,
  sort_at       bigint NOT NULL,
  PRIMARY KEY (task_id, user_id)
);
CREATE INDEX inbox_person ON inbox (workspace_id, user_id, archived_at);

CREATE TABLE notices (
  ord          bigserial PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces (id),
  task_id      text NOT NULL REFERENCES tasks (id),
  user_id      text NOT NULL,
  kind         text NOT NULL,
  level        text NOT NULL,
  actor_type   text NOT NULL,
  actor_id     text NOT NULL,
  at           bigint NOT NULL,
  comment_id   text,
  run_id       text,
  details      json,
  retired      boolean NOT NULL DEFAULT false
);
CREATE INDEX notices_row ON notices (task_id, user_id, ord);
CREATE INDEX notices_comment ON notices (comment_id) WHERE comment_id IS NOT NULL;

-- Present means unread.
CREATE TABLE task_marks (
  workspace_id text NOT NULL REFERENCES workspaces (id),
  task_id      text NOT NULL REFERENCES tasks (id),
  user_id      text NOT NULL,
  PRIMARY KEY (task_id, user_id)
);

CREATE TABLE pending_answers (
  task_id      text PRIMARY KEY REFERENCES tasks (id),
  workspace_id text NOT NULL REFERENCES workspaces (id),
  comment_id   text NOT NULL
);

CREATE TABLE preferences (
  workspace_id text NOT NULL REFERENCES workspaces (id),
  user_id      text NOT NULL,
  data         jsonb NOT NULL,
  PRIMARY KEY (workspace_id, user_id)
);

INSERT INTO subscriptions (workspace_id, task_id, user_id, reason)
  SELECT t.workspace_id, t.id, t.created_by, 'creator' FROM tasks t JOIN members m ON m.workspace_id = t.workspace_id AND m.user_id = t.created_by;
INSERT INTO subscriptions (workspace_id, task_id, user_id, reason)
  SELECT t.workspace_id, t.id, t.person_id, 'assignee' FROM tasks t JOIN members m ON m.workspace_id = t.workspace_id AND m.user_id = t.person_id
  ON CONFLICT DO NOTHING;
