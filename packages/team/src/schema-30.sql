ALTER TABLE triggers ADD COLUMN secret_last4 text;
UPDATE triggers SET secret = NULL, enabled = false WHERE secret IS NOT NULL;

ALTER TABLE feed ADD COLUMN at bigint NOT NULL DEFAULT (extract(epoch from now()) * 1000)::bigint;
CREATE INDEX feed_at ON feed USING brin (at);
