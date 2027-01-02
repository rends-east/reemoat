CREATE TABLE usage_unsaid (
  workspace_id text NOT NULL,
  bin          bigint NOT NULL,
  agent_id     text NOT NULL,
  machine_id   text NOT NULL,
  project_id   text NOT NULL,
  harness      text NOT NULL,
  models       text NOT NULL,
  model        text NOT NULL,
  runs         bigint NOT NULL DEFAULT 0,
  input        bigint NOT NULL DEFAULT 0,
  output       bigint NOT NULL DEFAULT 0,
  cache_read   bigint NOT NULL DEFAULT 0,
  cache_write  bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (workspace_id, bin, agent_id, machine_id, project_id, harness, models, model)
);

CREATE OR REPLACE FUNCTION count_run(run runs, ended text, at bigint) RETURNS void LANGUAGE plpgsql AS $$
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
  IF run.usage ->> 'costUsd' IS NULL AND jsonb_array_length(COALESCE(run.usage -> 'models', '[]')) > 0 AND NOT run.usage -> 'models' @> '[{"cacheUnsure": true}]' THEN
    INSERT INTO usage_unsaid AS u (workspace_id, bin, agent_id, machine_id, project_id, harness, models, model, runs, input, output, cache_read, cache_write)
      SELECT run.workspace_id, slot, run.agent_id, run.machine_id, project, agent_harness, string_agg(model, E'\n') OVER whole, model,
        CASE WHEN row_number() OVER (ORDER BY model) = 1 THEN 1 ELSE 0 END, input, output, cache_read, cache_write
      FROM (SELECT m ->> 'model' AS model, sum((m ->> 'input')::bigint) AS input, sum((m ->> 'output')::bigint) AS output,
          sum((m ->> 'cacheRead')::bigint) AS cache_read, sum((m ->> 'cacheWrite')::bigint) AS cache_write
        FROM jsonb_array_elements(run.usage -> 'models') m GROUP BY m ->> 'model') by_model
      WINDOW whole AS (ORDER BY model ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING)
    ON CONFLICT (workspace_id, bin, agent_id, machine_id, project_id, harness, models, model) DO UPDATE SET
      runs = u.runs + excluded.runs, input = u.input + excluded.input, output = u.output + excluded.output,
      cache_read = u.cache_read + excluded.cache_read, cache_write = u.cache_write + excluded.cache_write;
  END IF;
END $$;

INSERT INTO usage_unsaid (workspace_id, bin, agent_id, machine_id, project_id, harness, models, model, runs, input, output, cache_read, cache_write)
  SELECT workspace_id, bin, agent_id, machine_id, project_id, harness, models, model, sum(first), sum(input), sum(output), sum(cache_read), sum(cache_write)
  FROM (
    SELECT id, workspace_id, bin, agent_id, machine_id, project_id, harness, string_agg(model, E'\n') OVER whole AS models, model,
      CASE WHEN row_number() OVER (PARTITION BY id ORDER BY model) = 1 THEN 1 ELSE 0 END AS first, input, output, cache_read, cache_write
    FROM (
      SELECT r.id, r.workspace_id, r.finished_at - r.finished_at % 900000 AS bin, r.agent_id, r.machine_id, COALESCE(t.project_id, a.project_id, '') AS project_id,
        COALESCE(g.harness, '') AS harness, m ->> 'model' AS model, sum((m ->> 'input')::bigint) AS input, sum((m ->> 'output')::bigint) AS output,
        sum((m ->> 'cacheRead')::bigint) AS cache_read, sum((m ->> 'cacheWrite')::bigint) AS cache_write
      FROM runs r LEFT JOIN tasks t ON t.id = r.task_id LEFT JOIN firings f ON f.id = r.fire_id LEFT JOIN autopilots a ON a.id = f.autopilot_id LEFT JOIN agents g ON g.id = r.agent_id,
        jsonb_array_elements(CASE WHEN r.usage ->> 'costUsd' IS NULL THEN COALESCE(r.usage -> 'models', '[]') ELSE '[]' END) m
      WHERE r.status IN ('succeeded', 'failed', 'cancelled') AND r.finished_at IS NOT NULL
        AND NOT COALESCE(r.usage -> 'models', '[]') @> '[{"cacheUnsure": true}]'
      GROUP BY r.id, r.workspace_id, r.finished_at, r.agent_id, r.machine_id, t.project_id, a.project_id, g.harness, m ->> 'model'
    ) by_model
    WINDOW whole AS (PARTITION BY id ORDER BY model ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING)
  ) named
  GROUP BY 1, 2, 3, 4, 5, 6, 7, 8;
