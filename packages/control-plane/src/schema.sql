CREATE TABLE IF NOT EXISTS users (
  id          TEXT PRIMARY KEY,
  name        TEXT    NOT NULL UNIQUE,
  is_admin    INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL,
  disabled_at INTEGER,
  password_changed_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_users_name_folded ON users (lower(name));

CREATE TABLE IF NOT EXISTS api_keys (
  id         TEXT PRIMARY KEY,
  user_id    TEXT    NOT NULL,
  prefix     TEXT    NOT NULL,
  key_hash   TEXT    NOT NULL,
  created_at INTEGER NOT NULL,
  revoked_at INTEGER,
  last_used_at INTEGER,
  public_key TEXT,
  key_set_at INTEGER,
  approved   INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_api_keys_prefix ON api_keys (prefix);
CREATE INDEX IF NOT EXISTS idx_api_keys_user ON api_keys (user_id);

CREATE TABLE IF NOT EXISTS user_passwords (
  user_id    TEXT PRIMARY KEY,
  hash       TEXT    NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS user_sessions (
  id           TEXT PRIMARY KEY,
  user_id      TEXT    NOT NULL,
  prefix       TEXT    NOT NULL,
  token_hash   TEXT    NOT NULL,
  created_at   INTEGER NOT NULL,
  expires_at   INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  revoked_at   INTEGER,
  device_id    TEXT
);

CREATE INDEX IF NOT EXISTS idx_user_sessions_prefix ON user_sessions (prefix);
CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions (user_id, created_at);

CREATE TABLE IF NOT EXISTS user_session_origins (
  session_id TEXT PRIMARY KEY,
  ip         TEXT,
  user_agent TEXT
);

CREATE TABLE IF NOT EXISTS devices (
  id         TEXT PRIMARY KEY,
  user_id    TEXT    NOT NULL,
  name       TEXT    NOT NULL,
  platform   TEXT    NOT NULL,
  created_at INTEGER NOT NULL,
  revoked_at INTEGER,
  public_key TEXT,
  key_set_at INTEGER,
  approved   INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_devices_user ON devices (user_id, created_at);

CREATE TABLE IF NOT EXISTS machine_owners (
  machine_id TEXT PRIMARY KEY,
  user_id    TEXT    NOT NULL,
  label      TEXT    NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_machine_owners_label ON machine_owners (user_id, label);
CREATE INDEX IF NOT EXISTS idx_machine_owners_user ON machine_owners (user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_machine_owners_rank ON machine_owners (user_id, created_at, machine_id);

CREATE TABLE IF NOT EXISTS machines (
  id          TEXT PRIMARY KEY,
  name        TEXT    NOT NULL UNIQUE,
  created_at  INTEGER NOT NULL,
  enrolled_at INTEGER,
  revoked_at  INTEGER
);

CREATE INDEX IF NOT EXISTS idx_machines_created_at ON machines (created_at);
CREATE INDEX IF NOT EXISTS idx_users_created_at ON users (created_at);

CREATE TABLE IF NOT EXISTS grants (
  user_id    TEXT    NOT NULL,
  machine_id TEXT    NOT NULL,
  scopes     TEXT    NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, machine_id)
);

CREATE INDEX IF NOT EXISTS idx_grants_created_at ON grants (created_at);

CREATE INDEX IF NOT EXISTS idx_grants_machine ON grants (machine_id, created_at);

CREATE TABLE IF NOT EXISTS signing_keys (
  kid         TEXT PRIMARY KEY,
  private_pem TEXT    NOT NULL,
  public_jwk  TEXT    NOT NULL,
  created_at  INTEGER NOT NULL,
  retired_at  INTEGER
);

CREATE TABLE IF NOT EXISTS trust_roots (
  kid         TEXT PRIMARY KEY,
  public_jwk  TEXT    NOT NULL,
  private_pem TEXT,
  created_at  INTEGER NOT NULL,
  retired_at  INTEGER
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_trust_roots_one_live ON trust_roots ((retired_at IS NULL)) WHERE retired_at IS NULL;

CREATE TABLE IF NOT EXISTS key_statements (
  version    INTEGER PRIMARY KEY,
  root_kid   TEXT    NOT NULL,
  statement  TEXT    NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS root_endorsements (
  root_kid    TEXT    NOT NULL,
  signer_kid  TEXT    NOT NULL,
  endorsement TEXT    NOT NULL,
  created_at  INTEGER NOT NULL,
  PRIMARY KEY (root_kid, signer_kid)
);

CREATE TABLE IF NOT EXISTS enrollment_codes (
  id         TEXT PRIMARY KEY,
  code_hash  TEXT    NOT NULL UNIQUE,
  machine_id TEXT    NOT NULL,
  created_by TEXT    NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at    INTEGER,
  used_from  TEXT
);

CREATE INDEX IF NOT EXISTS idx_enrollment_codes_machine ON enrollment_codes (machine_id);

CREATE TABLE IF NOT EXISTS machine_tunnel_keys (
  id         TEXT PRIMARY KEY,
  machine_id TEXT    NOT NULL,
  prefix     TEXT    NOT NULL,
  key_hash   TEXT    NOT NULL,
  created_at INTEGER NOT NULL,
  revoked_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_machine_tunnel_keys_prefix ON machine_tunnel_keys (prefix);
CREATE INDEX IF NOT EXISTS idx_machine_tunnel_keys_machine ON machine_tunnel_keys (machine_id);

CREATE TABLE IF NOT EXISTS instance_settings (
  key        TEXT PRIMARY KEY,
  value      TEXT    NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT
);

CREATE TABLE IF NOT EXISTS pending_registrations (
  id            TEXT PRIMARY KEY,
  token_hash    TEXT    NOT NULL UNIQUE,
  name          TEXT    NOT NULL,
  name_folded   TEXT    NOT NULL,
  email         TEXT    NOT NULL,
  email_folded  TEXT    NOT NULL,
  password_hash TEXT    NOT NULL,
  created_at    INTEGER NOT NULL,
  expires_at    INTEGER NOT NULL,
  used_at       INTEGER,
  used_from     TEXT,
  claim_hash    TEXT
);

CREATE INDEX IF NOT EXISTS idx_pending_registrations_name ON pending_registrations (name_folded, used_at);
CREATE INDEX IF NOT EXISTS idx_pending_registrations_email ON pending_registrations (email_folded, used_at);
CREATE INDEX IF NOT EXISTS idx_pending_registrations_expires ON pending_registrations (expires_at);

CREATE TABLE IF NOT EXISTS user_emails (
  user_id      TEXT PRIMARY KEY,
  email        TEXT    NOT NULL,
  email_folded TEXT    NOT NULL,
  verified_at  INTEGER,
  updated_at   INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_user_emails_folded ON user_emails (email_folded);
CREATE UNIQUE INDEX IF NOT EXISTS idx_user_emails_verified
  ON user_emails (email_folded) WHERE verified_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS user_email_tokens (
  id           TEXT PRIMARY KEY,
  user_id      TEXT    NOT NULL,
  purpose      TEXT    NOT NULL,
  token_hash   TEXT    NOT NULL UNIQUE,
  email_folded TEXT    NOT NULL,
  created_at   INTEGER NOT NULL,
  expires_at   INTEGER NOT NULL,
  used_at      INTEGER,
  used_from    TEXT
);

CREATE INDEX IF NOT EXISTS idx_user_email_tokens_user ON user_email_tokens (user_id, purpose, used_at);
CREATE INDEX IF NOT EXISTS idx_user_email_tokens_expires ON user_email_tokens (expires_at);

CREATE TABLE IF NOT EXISTS mail_outbox (
  id         TEXT PRIMARY KEY,
  to_address TEXT    NOT NULL,
  to_folded  TEXT    NOT NULL,
  kind       TEXT    NOT NULL,
  subject    TEXT    NOT NULL,
  body       TEXT,
  created_at INTEGER NOT NULL,
  not_after  INTEGER NOT NULL,
  next_at    INTEGER NOT NULL,
  attempts   INTEGER NOT NULL DEFAULT 0,
  sent_at    INTEGER,
  failed_at  INTEGER,
  last_error TEXT
);

CREATE INDEX IF NOT EXISTS idx_mail_outbox_ready
  ON mail_outbox (next_at) WHERE sent_at IS NULL AND failed_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_mail_outbox_created ON mail_outbox (created_at);
CREATE INDEX IF NOT EXISTS idx_mail_outbox_notice ON mail_outbox (to_folded, kind, created_at);

CREATE TABLE IF NOT EXISTS password_obligations (
  user_id    TEXT PRIMARY KEY,
  reason     TEXT    NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS user_machine_limits (
  user_id      TEXT PRIMARY KEY,
  max_machines INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL,
  updated_by   TEXT
);

CREATE TABLE IF NOT EXISTS provisioning_keys (
  id         TEXT PRIMARY KEY,
  prefix     TEXT    NOT NULL,
  key_hash   TEXT    NOT NULL,
  created_at INTEGER NOT NULL,
  created_by TEXT,
  revoked_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_provisioning_keys_prefix ON provisioning_keys (prefix);

CREATE TABLE IF NOT EXISTS relay_tunnels (
  machine_id       TEXT PRIMARY KEY,
  relay_id         TEXT    NOT NULL,
  connected_at     INTEGER NOT NULL,
  last_seen_at     INTEGER NOT NULL,
  requests_proxied INTEGER NOT NULL DEFAULT 0,
  active_streams   INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_relay_tunnels_relay ON relay_tunnels (relay_id, last_seen_at);

CREATE TABLE IF NOT EXISTS relay_instances (
  relay_id     TEXT PRIMARY KEY,
  nonce        TEXT    NOT NULL,
  claimed_at   INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS machine_links (
  id                TEXT PRIMARY KEY,
  source_machine_id TEXT    NOT NULL,
  target_machine_id TEXT    NOT NULL,
  created_by        TEXT    NOT NULL,
  created_at        INTEGER NOT NULL,
  revoked_at        INTEGER
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_machine_links_live
  ON machine_links (source_machine_id, target_machine_id) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_machine_links_target
  ON machine_links (target_machine_id) WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS account_permissions (
  user_id             TEXT PRIMARY KEY,
  agent_messaging_off INTEGER NOT NULL,
  updated_at          INTEGER NOT NULL,
  tasks_move_off      INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS machine_permissions (
  machine_id          TEXT PRIMARY KEY,
  agent_messaging_off INTEGER NOT NULL,
  updated_at          INTEGER NOT NULL,
  isolated            INTEGER NOT NULL DEFAULT 0,
  tasks_move_off      INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS machine_visibility (
  machine_id TEXT PRIMARY KEY,
  listed     INTEGER NOT NULL,
  agents     INTEGER,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS machine_visible_devices (
  machine_id TEXT NOT NULL,
  ref        TEXT NOT NULL,
  PRIMARY KEY (machine_id, ref)
);

CREATE TABLE IF NOT EXISTS approvals (
  user_id     TEXT    NOT NULL,
  ref         TEXT    NOT NULL,
  asker_key   TEXT    NOT NULL,
  machine_id  TEXT    NOT NULL,
  machine_key TEXT    NOT NULL,
  by_key      TEXT    NOT NULL,
  at          INTEGER NOT NULL,
  mac         TEXT    NOT NULL,
  PRIMARY KEY (ref, machine_id, by_key)
);

CREATE INDEX IF NOT EXISTS idx_approvals_by ON approvals (user_id, by_key);

CREATE TABLE IF NOT EXISTS machine_last_seen (
  machine_id TEXT PRIMARY KEY,
  at         INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS user_totp (
  user_id    TEXT PRIMARY KEY,
  sealed     TEXT    NOT NULL,
  last_step  INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS user_recovery_codes (
  user_id   TEXT    NOT NULL,
  code_hash TEXT    NOT NULL,
  used_at   INTEGER,
  PRIMARY KEY (user_id, code_hash)
);

CREATE TABLE IF NOT EXISTS user_passkeys (
  id            TEXT PRIMARY KEY,
  user_id       TEXT    NOT NULL,
  credential_id TEXT    NOT NULL UNIQUE,
  public_key    TEXT    NOT NULL,
  algorithm     INTEGER NOT NULL,
  counter       INTEGER NOT NULL,
  name          TEXT    NOT NULL,
  created_at    INTEGER NOT NULL,
  last_used_at  INTEGER
);

CREATE INDEX IF NOT EXISTS idx_user_passkeys_user ON user_passkeys (user_id);

CREATE TABLE IF NOT EXISTS google_links (
  user_id   TEXT PRIMARY KEY,
  sub       TEXT    NOT NULL UNIQUE,
  email     TEXT,
  linked_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS user_pictures (
  user_id TEXT PRIMARY KEY,
  type    TEXT    NOT NULL,
  bytes   BLOB    NOT NULL,
  version INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS user_name_changes (
  user_id TEXT    NOT NULL,
  at      INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_user_name_changes_user ON user_name_changes (user_id, at);
