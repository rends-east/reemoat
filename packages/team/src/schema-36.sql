-- Who started a run or added to it: each of them may stop it.
ALTER TABLE runs ADD COLUMN stoppers text[] NOT NULL DEFAULT '{}';
UPDATE runs SET stoppers = ARRAY[started_by];
