ALTER TABLE people ADD COLUMN time_zone text;
ALTER TABLE people ADD COLUMN git_name text;
ALTER TABLE people ADD COLUMN git_email text;

CREATE TABLE comment_says (
  comment_id text NOT NULL REFERENCES comments (id) ON DELETE CASCADE,
  run_id     text NOT NULL REFERENCES runs (id) ON DELETE CASCADE,
  PRIMARY KEY (comment_id, run_id)
);
