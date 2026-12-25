ALTER TABLE agents ADD COLUMN mode text NOT NULL DEFAULT 'in_place';

ALTER TABLE runs ADD COLUMN waiting_folder text, ADD COLUMN waiting_by text, ADD COLUMN handover json;

DROP INDEX runs_open;
CREATE INDEX runs_open ON runs (machine_id, ord) WHERE status IN ('queued', 'claimed', 'waiting_folder', 'running');
