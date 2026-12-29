-- The server's GitHub App, where an admin made it from the page; its three secrets are sealed.
CREATE TABLE github_app (
  one            boolean PRIMARY KEY DEFAULT true CHECK (one),
  app_id         bigint NOT NULL,
  slug           text NOT NULL,
  name           text NOT NULL,
  owner          text NOT NULL,
  url            text NOT NULL,
  client_id      text NOT NULL,
  client_secret  text NOT NULL,
  private_key    text NOT NULL,
  webhook_secret text NOT NULL,
  made_by        text NOT NULL,
  made_at        bigint NOT NULL
);
