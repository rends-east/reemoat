ALTER TABLE runs ADD COLUMN stoppers text[] NOT NULL DEFAULT '{}';
UPDATE runs SET stoppers = ARRAY[started_by];
