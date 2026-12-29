ALTER TABLE machines ADD COLUMN key_hash text;
ALTER TABLE pulls ADD COLUMN insider boolean NOT NULL DEFAULT false;
ALTER TABLE launch_commands ADD COLUMN code text;

-- The documents that hold each document file.
CREATE TABLE doc_files (
  file_id text NOT NULL REFERENCES files (id) ON DELETE CASCADE,
  doc_id  text NOT NULL REFERENCES docs (id) ON DELETE CASCADE,
  PRIMARY KEY (file_id, doc_id)
);
CREATE INDEX doc_files_doc ON doc_files (doc_id);

INSERT INTO doc_files (file_id, doc_id)
SELECT f.id, t.doc_id
FROM (
  SELECT d.id AS doc_id, d.workspace_id, d.content AS said FROM docs d
  UNION ALL SELECT d.id, d.workspace_id, v.content FROM doc_versions v JOIN docs d ON d.id = v.doc_id
  UNION ALL SELECT c.doc_id, c.workspace_id, c.text FROM doc_comments c
) t
CROSS JOIN LATERAL regexp_matches(t.said, 'attachment://([A-Za-z0-9_-]+)', 'g') AS found
JOIN files f ON f.id = found[1] AND f.workspace_id = t.workspace_id AND f.kept
ON CONFLICT DO NOTHING;
