CREATE TABLE git_allow (
  entry    text PRIMARY KEY,
  added_by text NOT NULL,
  added_at bigint NOT NULL
);

ALTER TABLE pulls ADD COLUMN checked_sha text;
