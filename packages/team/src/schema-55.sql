ALTER TABLE tasks ADD COLUMN person_ids text[] NOT NULL DEFAULT '{}';
UPDATE tasks SET person_ids = ARRAY[person_id] WHERE person_id IS NOT NULL;
ALTER TABLE tasks ADD CONSTRAINT tasks_people CHECK (person_id IS NOT DISTINCT FROM person_ids[1]);
