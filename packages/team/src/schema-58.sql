INSERT INTO subscriptions (workspace_id, task_id, user_id, reason)
SELECT t.workspace_id, t.id, m.user_id, 'assignee'
FROM tasks t
JOIN members m ON m.workspace_id = t.workspace_id AND m.user_id = ANY(t.person_ids[2:])
WHERE NOT EXISTS (
  WITH RECURSIVE above(id) AS (
    SELECT t.parent_id WHERE t.parent_id IS NOT NULL
    UNION
    SELECT p.parent_id FROM above a JOIN tasks p ON p.id = a.id WHERE p.parent_id IS NOT NULL
  )
  SELECT 1 FROM above a JOIN subscriptions x ON x.task_id = a.id WHERE x.user_id = m.user_id AND x.subtree
)
ON CONFLICT (task_id, user_id) DO NOTHING;

ALTER TABLE tasks DROP CONSTRAINT tasks_people;
ALTER TABLE tasks DROP COLUMN person_ids;
