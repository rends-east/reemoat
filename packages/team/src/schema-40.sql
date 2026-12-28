-- The one built-in status a workspace may let agents start in: on, as it always was.
ALTER TABLE workspaces ADD COLUMN backlog_parking boolean NOT NULL DEFAULT true;

CREATE OR REPLACE FUNCTION task_status() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.parked := false;
  NEW.category := CASE NEW.status WHEN 'backlog' THEN 'unstarted' WHEN 'todo' THEN 'unstarted' WHEN 'in_progress' THEN 'started'
    WHEN 'in_review' THEN 'started' WHEN 'blocked' THEN 'started' WHEN 'done' THEN 'done' WHEN 'cancelled' THEN 'closed' END;
  IF NEW.status = 'backlog' THEN
    SELECT w.backlog_parking INTO NEW.parked FROM workspaces w WHERE w.id = NEW.workspace_id;
  ELSIF NEW.category IS NULL THEN
    SELECT s.category, s.parking INTO NEW.category, NEW.parked FROM statuses s WHERE s.workspace_id = NEW.workspace_id AND s.key = NEW.status;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'there is no status %', NEW.status;
    END IF;
  END IF;
  RETURN NEW;
END
$$;
