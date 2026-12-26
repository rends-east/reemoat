CREATE TABLE statuses (
  workspace_id text NOT NULL REFERENCES workspaces (id),
  key          text NOT NULL,
  name         text NOT NULL,
  folded       text NOT NULL,
  description  text NOT NULL,
  category     text NOT NULL,
  color        text NOT NULL,
  parking      boolean NOT NULL,
  position     double precision NOT NULL,
  -- For good: the key stays taken, and old rows are still read by it.
  archived     boolean NOT NULL DEFAULT false,
  PRIMARY KEY (workspace_id, key)
);
CREATE UNIQUE INDEX statuses_name ON statuses (workspace_id, folded) WHERE NOT archived;

ALTER TABLE tasks ADD COLUMN category text NOT NULL DEFAULT 'unstarted', ADD COLUMN parked boolean NOT NULL DEFAULT false;
-- Only the seven exist yet; `todo` is what the defaults already say.
UPDATE tasks SET parked = status = 'backlog',
  category = CASE status WHEN 'done' THEN 'done' WHEN 'cancelled' THEN 'closed' WHEN 'backlog' THEN 'unstarted' ELSE 'started' END
  WHERE status <> 'todo';

CREATE FUNCTION task_status() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.parked := NEW.status = 'backlog';
  NEW.category := CASE NEW.status WHEN 'backlog' THEN 'unstarted' WHEN 'todo' THEN 'unstarted' WHEN 'in_progress' THEN 'started'
    WHEN 'in_review' THEN 'started' WHEN 'blocked' THEN 'started' WHEN 'done' THEN 'done' WHEN 'cancelled' THEN 'closed' END;
  IF NEW.category IS NULL THEN
    SELECT s.category, s.parking INTO NEW.category, NEW.parked FROM statuses s WHERE s.workspace_id = NEW.workspace_id AND s.key = NEW.status;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'there is no status %', NEW.status;
    END IF;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER tasks_status BEFORE INSERT OR UPDATE OF status ON tasks FOR EACH ROW EXECUTE FUNCTION task_status();

ALTER TABLE machines ADD COLUMN processes boolean NOT NULL DEFAULT false;
