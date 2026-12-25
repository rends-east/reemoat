-- Set by the owner's removal, cleared if the same machine links again.
ALTER TABLE machines ADD COLUMN removed_at bigint;
