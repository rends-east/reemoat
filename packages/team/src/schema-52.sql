ALTER TABLE squads ADD COLUMN emoji text, ADD COLUMN updated_at bigint;

CREATE TABLE squad_avatars (
  squad_id text PRIMARY KEY REFERENCES squads (id) ON DELETE CASCADE,
  type     text NOT NULL,
  etag     text NOT NULL,
  bytes    bytea NOT NULL
);

-- A task a person began to bring a squad in: the one place a run may make agents from.
ALTER TABLE tasks ADD COLUMN squad_import boolean NOT NULL DEFAULT false, ADD COLUMN squad_import_by text, ADD COLUMN squad_import_made integer NOT NULL DEFAULT 0;
