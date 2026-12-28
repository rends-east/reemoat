-- Addresses of code hosts a server admin opened from the page, beside those of the variable.
CREATE TABLE git_allow (
  entry    text PRIMARY KEY,
  added_by text NOT NULL,
  added_at bigint NOT NULL
);

-- The head a connected server's checks were last asked for.
ALTER TABLE pulls ADD COLUMN checked_sha text;
