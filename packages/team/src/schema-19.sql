ALTER TABLE runs ADD COLUMN usage jsonb;
CREATE INDEX runs_claimed ON runs (workspace_id, claimed_at) WHERE claimed_at IS NOT NULL;
CREATE INDEX runs_pending ON runs (workspace_id, status) WHERE status IN ('queued', 'claimed', 'waiting_folder', 'running');

CREATE TABLE workspace_limits (
  workspace_id  text PRIMARY KEY REFERENCES workspaces (id),
  at_once       integer,
  per_day       integer,
  storage_bytes bigint
);

-- A count row has an outcome and no tokens; a model's row has tokens and no outcome.
CREATE TABLE usage_bins (
  workspace_id text NOT NULL,
  bin          bigint NOT NULL,
  agent_id     text NOT NULL,
  machine_id   text NOT NULL,
  project_id   text NOT NULL,
  harness      text NOT NULL,
  model        text NOT NULL,
  outcome      text NOT NULL,
  code         text NOT NULL,
  runs         bigint NOT NULL DEFAULT 0,
  started      bigint NOT NULL DEFAULT 0,
  ms           bigint NOT NULL DEFAULT 0,
  reported     bigint NOT NULL DEFAULT 0,
  priced       bigint NOT NULL DEFAULT 0,
  cost_micro   bigint NOT NULL DEFAULT 0,
  input        bigint NOT NULL DEFAULT 0,
  output       bigint NOT NULL DEFAULT 0,
  cache_read   bigint NOT NULL DEFAULT 0,
  cache_write  bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (workspace_id, bin, agent_id, machine_id, project_id, harness, model, outcome, code)
);

CREATE FUNCTION count_run(run runs, ended text, at bigint) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  slot bigint := at - at % 900000;
  project text;
  agent_harness text;
BEGIN
  project := COALESCE(
    (SELECT t.project_id FROM tasks t WHERE t.id = run.task_id),
    (SELECT a.project_id FROM firings f JOIN autopilots a ON a.id = f.autopilot_id WHERE f.id = run.fire_id), '');
  agent_harness := COALESCE((SELECT harness FROM agents WHERE id = run.agent_id), '');
  INSERT INTO usage_bins AS b (workspace_id, bin, agent_id, machine_id, project_id, harness, model, outcome, code, runs, started, ms, reported, priced, cost_micro)
    VALUES (run.workspace_id, slot, run.agent_id, run.machine_id, project, agent_harness, '', ended, COALESCE(run.error_code, ''), 1,
      CASE WHEN run.started_at IS NULL THEN 0 ELSE 1 END,
      COALESCE(GREATEST(at - run.started_at, 0), 0),
      CASE WHEN jsonb_array_length(COALESCE(run.usage -> 'models', '[]')) > 0 THEN 1 ELSE 0 END,
      CASE WHEN run.usage ->> 'costUsd' IS NULL THEN 0 ELSE 1 END,
      COALESCE(round((run.usage ->> 'costUsd')::numeric * 1000000), 0))
    ON CONFLICT (workspace_id, bin, agent_id, machine_id, project_id, harness, model, outcome, code) DO UPDATE SET
      runs = b.runs + excluded.runs, started = b.started + excluded.started, ms = b.ms + excluded.ms,
      reported = b.reported + excluded.reported, priced = b.priced + excluded.priced, cost_micro = b.cost_micro + excluded.cost_micro;
  INSERT INTO usage_bins AS b (workspace_id, bin, agent_id, machine_id, project_id, harness, model, outcome, code, input, output, cache_read, cache_write)
    SELECT run.workspace_id, slot, run.agent_id, run.machine_id, project, agent_harness, m ->> 'model', '', '',
      sum((m ->> 'input')::bigint), sum((m ->> 'output')::bigint), sum((m ->> 'cacheRead')::bigint), sum((m ->> 'cacheWrite')::bigint)
    FROM jsonb_array_elements(COALESCE(run.usage -> 'models', '[]')) m GROUP BY m ->> 'model'
    ON CONFLICT (workspace_id, bin, agent_id, machine_id, project_id, harness, model, outcome, code) DO UPDATE SET
      input = b.input + excluded.input, output = b.output + excluded.output,
      cache_read = b.cache_read + excluded.cache_read, cache_write = b.cache_write + excluded.cache_write;
END $$;

CREATE FUNCTION count_ended_run() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM count_run(OLD, 'cancelled', (extract(epoch FROM clock_timestamp()) * 1000)::bigint);
    RETURN OLD;
  END IF;
  PERFORM count_run(NEW, NEW.status, COALESCE(NEW.finished_at, (extract(epoch FROM clock_timestamp()) * 1000)::bigint));
  RETURN NULL;
END $$;

-- A final status never becomes unfinished again, so each run passes here once.
CREATE TRIGGER runs_counted AFTER UPDATE OF status ON runs FOR EACH ROW
  WHEN (OLD.status NOT IN ('succeeded', 'failed', 'cancelled') AND NEW.status IN ('succeeded', 'failed', 'cancelled'))
  EXECUTE FUNCTION count_ended_run();
-- A live run that goes with its task or chat would otherwise never be counted.
CREATE TRIGGER runs_counted_gone BEFORE DELETE ON runs FOR EACH ROW
  WHEN (OLD.status NOT IN ('succeeded', 'failed', 'cancelled'))
  EXECUTE FUNCTION count_ended_run();

INSERT INTO usage_bins (workspace_id, bin, agent_id, machine_id, project_id, harness, model, outcome, code, runs, started, ms)
  SELECT r.workspace_id, r.finished_at - r.finished_at % 900000, r.agent_id, r.machine_id, COALESCE(t.project_id, a.project_id, ''), COALESCE(g.harness, ''), '', r.status,
    COALESCE(r.error_code, ''), count(*), count(r.started_at), COALESCE(sum(GREATEST(r.finished_at - r.started_at, 0)), 0)
  FROM runs r LEFT JOIN tasks t ON t.id = r.task_id LEFT JOIN firings f ON f.id = r.fire_id LEFT JOIN autopilots a ON a.id = f.autopilot_id LEFT JOIN agents g ON g.id = r.agent_id
  WHERE r.status IN ('succeeded', 'failed', 'cancelled') AND r.finished_at IS NOT NULL
  GROUP BY 1, 2, 3, 4, 5, 6, 8, 9;
