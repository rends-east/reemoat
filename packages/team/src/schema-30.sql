-- A webhook's signing secret is sealed, with its last four apart. Nothing is released yet, so plain ones are dropped,
-- and their triggers switched off rather than left to take unsigned deliveries.
ALTER TABLE triggers ADD COLUMN secret_last4 text;
UPDATE triggers SET secret = NULL, enabled = false WHERE secret IS NOT NULL;

-- When a feed row was written, so that old ones can go.
ALTER TABLE feed ADD COLUMN at bigint NOT NULL DEFAULT (extract(epoch from now()) * 1000)::bigint;
CREATE INDEX feed_at ON feed USING brin (at);
