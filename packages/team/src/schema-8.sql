ALTER TABLE projects
  ADD COLUMN description text NOT NULL DEFAULT '',
  ADD COLUMN status text NOT NULL DEFAULT 'planned',
  ADD COLUMN priority text NOT NULL DEFAULT 'none',
  ADD COLUMN lead_type text,
  ADD COLUMN lead_id text,
  ADD COLUMN start_on text,
  ADD COLUMN due_on text,
  ADD COLUMN archived boolean NOT NULL DEFAULT false;

ALTER TABLE tasks ADD COLUMN duplicate_of text REFERENCES tasks (id);
CREATE INDEX tasks_duplicate ON tasks (duplicate_of) WHERE duplicate_of IS NOT NULL;
