ALTER TABLE agents ADD COLUMN wait_limit boolean NOT NULL DEFAULT false, ADD COLUMN held_code text, ADD COLUMN held_until bigint, ADD COLUMN held_run text;
ALTER TABLE runs ADD COLUMN first_cause text, ADD COLUMN limit_waits integer NOT NULL DEFAULT 0;
ALTER TABLE machines ADD COLUMN disk json;
ALTER TABLE tasks ADD COLUMN closed_at bigint;

UPDATE tasks t SET closed_at = COALESCE((SELECT h.at FROM history h WHERE h.task_id = t.id AND h.kind = 'status' ORDER BY h.ord DESC LIMIT 1), t.updated_at)
  WHERE t.category IN ('done', 'closed');

-- Fires after `tasks_status`, by name, so the category is already the new one.
CREATE FUNCTION task_closed_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.category NOT IN ('done', 'closed') THEN
    NEW.closed_at := NULL;
  ELSIF TG_OP = 'INSERT' THEN
    NEW.closed_at := COALESCE(NEW.closed_at, NEW.updated_at);
  ELSIF OLD.category NOT IN ('done', 'closed') AND NEW.closed_at IS NOT DISTINCT FROM OLD.closed_at THEN
    NEW.closed_at := GREATEST(NEW.updated_at, (extract(epoch from clock_timestamp()) * 1000)::bigint);
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER tasks_status_closed BEFORE INSERT OR UPDATE OF status, category ON tasks FOR EACH ROW EXECUTE FUNCTION task_closed_at();
