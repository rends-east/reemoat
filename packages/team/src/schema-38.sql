-- What a person wrote of themselves for the agents they work with.
CREATE TABLE person_about (
  user_id text PRIMARY KEY,
  about text NOT NULL,
  updated_at bigint NOT NULL
);
