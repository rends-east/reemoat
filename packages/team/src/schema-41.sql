CREATE TABLE properties (
  id           text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces (id),
  name         text NOT NULL,
  folded       text NOT NULL,
  type         text NOT NULL,
  options      json NOT NULL,
  position     integer NOT NULL,
  archived_at  bigint,
  made_at      bigint NOT NULL
);
CREATE UNIQUE INDEX properties_name ON properties (workspace_id, folded) WHERE archived_at IS NULL;

CREATE TABLE task_properties (
  workspace_id text NOT NULL REFERENCES workspaces (id),
  task_id      text NOT NULL REFERENCES tasks (id),
  property_id  text NOT NULL REFERENCES properties (id),
  value        jsonb NOT NULL,
  PRIMARY KEY (task_id, property_id)
);
CREATE INDEX task_properties_property ON task_properties (property_id);
