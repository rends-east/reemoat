-- The last word of each machine's programs on what is left of their plans.
CREATE TABLE machine_plans (
  machine_id text NOT NULL REFERENCES machines (id) ON DELETE CASCADE,
  harness text NOT NULL,
  observed_at bigint NOT NULL,
  snapshot json NOT NULL,
  PRIMARY KEY (machine_id, harness)
);
