-- Re-applied on every open: every statement must be idempotent. A new column goes through store.ts migrate(),
-- additions only, and CP_SCHEMA_VERSION does not move for it (a bump crash-loops a rolled-back image).

CREATE TABLE IF NOT EXISTS users (
  id          TEXT PRIMARY KEY,          -- u_<hex>
  name        TEXT    NOT NULL UNIQUE,
  is_admin    INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL,
  disabled_at INTEGER,
  -- Written only when the person chooses a password; admin-issued and bootstrap passwords leave it alone.
  password_changed_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_users_name_folded ON users (lower(name));

-- Only a hash is stored; `prefix` is clear text for an indexed lookup. No route mints a key for anyone but the caller.
CREATE TABLE IF NOT EXISTS api_keys (
  id         TEXT PRIMARY KEY,           -- ak_<hex>
  user_id    TEXT    NOT NULL,
  prefix     TEXT    NOT NULL,
  key_hash   TEXT    NOT NULL,
  created_at INTEGER NOT NULL,
  revoked_at INTEGER,
  last_used_at INTEGER,
  -- The X25519 key a script holding this key dials with (Q1.661). Not unique: a refusal would say another account holds it.
  public_key TEXT,
  key_set_at INTEGER,
  -- As on devices, about the key it is bound to.
  approved   INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_api_keys_prefix ON api_keys (prefix);
CREATE INDEX IF NOT EXISTS idx_api_keys_user ON api_keys (user_id);

-- No row means the account predates passwords and may set a first one without a current one.
CREATE TABLE IF NOT EXISTS user_passwords (
  user_id    TEXT PRIMARY KEY,
  hash       TEXT    NOT NULL,
  updated_at INTEGER NOT NULL
);

-- A bearer token in an Authorization header, never a cookie: CORS allows * only because no credential is ambient.
CREATE TABLE IF NOT EXISTS user_sessions (
  id           TEXT PRIMARY KEY,         -- s_<hex>
  user_id      TEXT    NOT NULL,
  prefix       TEXT    NOT NULL,
  token_hash   TEXT    NOT NULL,
  created_at   INTEGER NOT NULL,
  -- last_seen_at plus SESSION_IDLE_MS, moved with it by touchSession: an age ends no session (Q1.663).
  expires_at   INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  revoked_at   INTEGER,
  device_id    TEXT
);

CREATE INDEX IF NOT EXISTS idx_user_sessions_prefix ON user_sessions (prefix);
-- The index on device_id lives in store.ts migrate(): this file runs before migrate adds the column.
CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions (user_id, created_at);

-- Caller-supplied, so nothing may ever authorize on these.
CREATE TABLE IF NOT EXISTS user_session_origins (
  session_id TEXT PRIMARY KEY,
  ip         TEXT,
  user_agent TEXT
);

-- An installation of the app: not a secret and not an authorization subject.
CREATE TABLE IF NOT EXISTS devices (
  id         TEXT PRIMARY KEY,          -- dv_<hex>
  user_id    TEXT    NOT NULL,
  name       TEXT    NOT NULL,
  platform   TEXT    NOT NULL,
  created_at INTEGER NOT NULL,
  revoked_at INTEGER,
  -- X25519 public key (base64url), named in every capability minted for this device.
  public_key TEXT,
  key_set_at INTEGER,
  -- 0: nobody has said from an approved device that it is theirs (Q1.668). The default is for rows older than the question.
  approved   INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_devices_user ON devices (user_id, created_at);

-- Ownership, separate from grants. created_at is when this user acquired the machine; quota.ts ranks on it.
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
  id          TEXT PRIMARY KEY,          -- m_<hex>
  name        TEXT    NOT NULL UNIQUE,
  created_at  INTEGER NOT NULL,
  enrolled_at INTEGER,
  -- Stops new tokens being minted; issued tokens stay valid until they expire.
  revoked_at  INTEGER
  -- machine_key, machine_key_set_at: added by store.ts migrate(). Pinned on first announcement; a different later key is refused.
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

-- Retired rather than deleted so a rotation can overlap: the oldest active key signs, and a daemon takes the newer set on its next dial.
CREATE TABLE IF NOT EXISTS signing_keys (
  kid         TEXT PRIMARY KEY,          -- k_<hex>
  private_pem TEXT    NOT NULL,          -- a PEM, or wrapped under REEMOAT_CP_KEY_SECRET (keys.ts)
  public_jwk  TEXT    NOT NULL,
  created_at  INTEGER NOT NULL,
  retired_at  INTEGER
);

-- The key that vouches for signing_keys. private_pem is NULL for a root kept off this host; at most one row is live.
CREATE TABLE IF NOT EXISTS trust_roots (
  kid         TEXT PRIMARY KEY,          -- k_<hex>
  public_jwk  TEXT    NOT NULL,
  private_pem TEXT,
  created_at  INTEGER NOT NULL,
  retired_at  INTEGER
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_trust_roots_one_live ON trust_roots ((retired_at IS NULL)) WHERE retired_at IS NULL;

-- What a root said the signing keys are. Enrollment hands a daemon the newest; a version is never reused.
CREATE TABLE IF NOT EXISTS key_statements (
  version    INTEGER PRIMARY KEY,
  root_kid   TEXT    NOT NULL,
  statement  TEXT    NOT NULL,
  created_at INTEGER NOT NULL
);

-- A root named by a key a daemon already trusts: a signing key introduces one, the previous root hands over to one.
CREATE TABLE IF NOT EXISTS root_endorsements (
  root_kid    TEXT    NOT NULL,
  signer_kid  TEXT    NOT NULL,
  endorsement TEXT    NOT NULL,
  created_at  INTEGER NOT NULL,
  PRIMARY KEY (root_kid, signer_kid)
);

-- Single-use is enforced by the conditional UPDATE on used_at IS NULL.
CREATE TABLE IF NOT EXISTS enrollment_codes (
  id         TEXT PRIMARY KEY,           -- ec_<hex>
  code_hash  TEXT    NOT NULL UNIQUE,
  machine_id TEXT    NOT NULL,
  created_by TEXT    NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at    INTEGER,
  used_from  TEXT
);

CREATE INDEX IF NOT EXISTS idx_enrollment_codes_machine ON enrollment_codes (machine_id);

-- The secret a daemon proves itself with to the team server; retired, not deleted, on re-enrollment.
CREATE TABLE IF NOT EXISTS machine_tunnel_keys (
  id         TEXT PRIMARY KEY,           -- mt_<hex>
  machine_id TEXT    NOT NULL,
  prefix     TEXT    NOT NULL,
  key_hash   TEXT    NOT NULL,
  created_at INTEGER NOT NULL,
  revoked_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_machine_tunnel_keys_prefix ON machine_tunnel_keys (prefix);
CREATE INDEX IF NOT EXISTS idx_machine_tunnel_keys_machine ON machine_tunnel_keys (machine_id);

-- A missing row means "fall back to the environment", so nothing seeds it. No route returns smtp.password.
CREATE TABLE IF NOT EXISTS instance_settings (
  key        TEXT PRIMARY KEY,
  value      TEXT    NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT
);

CREATE TABLE IF NOT EXISTS pending_registrations (
  id            TEXT PRIMARY KEY,          -- pr_<hex>
  token_hash    TEXT    NOT NULL UNIQUE,
  name          TEXT    NOT NULL,
  name_folded   TEXT    NOT NULL,
  email         TEXT    NOT NULL,
  email_folded  TEXT    NOT NULL,
  password_hash TEXT    NOT NULL,
  created_at    INTEGER NOT NULL,
  expires_at    INTEGER NOT NULL,
  used_at       INTEGER,
  -- The confirming address, or a burn reason: 'superseded', 'name_taken', 'email_taken'.
  used_from     TEXT,
  -- The hash of what the asking browser was handed: it makes the account with no password typed.
  claim_hash    TEXT
);

CREATE INDEX IF NOT EXISTS idx_pending_registrations_name ON pending_registrations (name_folded, used_at);
CREATE INDEX IF NOT EXISTS idx_pending_registrations_email ON pending_registrations (email_folded, used_at);
CREATE INDEX IF NOT EXISTS idx_pending_registrations_expires ON pending_registrations (expires_at);

-- Uniqueness applies only to verified rows, so an unverified claim reserves nothing.
CREATE TABLE IF NOT EXISTS user_emails (
  user_id      TEXT PRIMARY KEY,
  email        TEXT    NOT NULL,
  email_folded TEXT    NOT NULL,
  -- NULL means claimed and unproved: POST /v1/forgot will not mail it.
  verified_at  INTEGER,
  updated_at   INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_user_emails_folded ON user_emails (email_folded);
CREATE UNIQUE INDEX IF NOT EXISTS idx_user_emails_verified
  ON user_emails (email_folded) WHERE verified_at IS NOT NULL;

-- Every claim must match user_emails.email_folded, so a link for an old address cannot verify a new one.
CREATE TABLE IF NOT EXISTS user_email_tokens (
  id           TEXT PRIMARY KEY,           -- ut_<hex>
  user_id      TEXT    NOT NULL,
  -- 'verify' | 'reset'. An invitation is a 'reset' for an account with no password yet.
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

-- `body` holds a live one-time link: cleared with sent_at, kept on failure only until not_after.
CREATE TABLE IF NOT EXISTS mail_outbox (
  id         TEXT PRIMARY KEY,             -- mo_<hex>
  to_address TEXT    NOT NULL,
  to_folded  TEXT    NOT NULL,
  kind       TEXT    NOT NULL,
  subject    TEXT    NOT NULL,
  body       TEXT,
  created_at INTEGER NOT NULL,
  not_after  INTEGER NOT NULL,
  -- Doubles as the claim lease, so a crashed send becomes eligible again.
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

-- A row is the obligation to replace the password; cleared with the new hash, not by enable.
CREATE TABLE IF NOT EXISTS password_obligations (
  user_id    TEXT PRIMARY KEY,
  reason     TEXT    NOT NULL,             -- 'admin_created'
  created_at INTEGER NOT NULL
);

-- No row means the instance default; 0 is a real limit. Capped by MAX_MACHINES_PER_USER.
CREATE TABLE IF NOT EXISTS user_machine_limits (
  user_id      TEXT PRIMARY KEY,
  max_machines INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL,
  updated_by   TEXT
);

-- Authorizes POST /v1/provision only. At most one is live: minting retires the previous row in the same transaction.
CREATE TABLE IF NOT EXISTS provisioning_keys (
  id         TEXT PRIMARY KEY,           -- pk_<hex>
  prefix     TEXT    NOT NULL,
  key_hash   TEXT    NOT NULL,
  created_at INTEGER NOT NULL,
  created_by TEXT,
  revoked_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_provisioning_keys_prefix ON provisioning_keys (prefix);

-- Kept for existing databases, written by nothing now: tunnel presence, best-effort; read with a staleness window since a killed relay leaves rows.
CREATE TABLE IF NOT EXISTS relay_tunnels (
  machine_id       TEXT PRIMARY KEY,
  relay_id         TEXT    NOT NULL,
  connected_at     INTEGER NOT NULL,
  last_seen_at     INTEGER NOT NULL,
  requests_proxied INTEGER NOT NULL DEFAULT 0,
  active_streams   INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_relay_tunnels_relay ON relay_tunnels (relay_id, last_seen_at);

-- A relay refuses to start while a live other process holds its relay_id: two on one slot sweep each other.
CREATE TABLE IF NOT EXISTS relay_instances (
  relay_id     TEXT PRIMARY KEY,
  nonce        TEXT    NOT NULL,
  claimed_at   INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);

-- A source machine's agents may message a target's (Q7.150). Both owned by created_by at creation.
CREATE TABLE IF NOT EXISTS machine_links (
  id                TEXT PRIMARY KEY,   -- lk_<hex>
  source_machine_id TEXT    NOT NULL,
  target_machine_id TEXT    NOT NULL,
  created_by        TEXT    NOT NULL,
  created_at        INTEGER NOT NULL,
  -- No mint hands a revoked link out again.
  revoked_at        INTEGER
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_machine_links_live
  ON machine_links (source_machine_id, target_machine_id) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_machine_links_target
  ON machine_links (target_machine_id) WHERE revoked_at IS NULL;

-- Whether an account's machines may message each other at all (Q2.244). No row means on.
CREATE TABLE IF NOT EXISTS account_permissions (
  user_id             TEXT PRIMARY KEY,
  agent_messaging_off INTEGER NOT NULL,
  -- A stamp above every earlier one in either permissions table, so a daemon can refuse a stale copy (Q1.654).
  updated_at          INTEGER NOT NULL,
  -- Whether a task's run may move between its machines (Q2.269). Also added by migrate().
  tasks_move_off      INTEGER NOT NULL DEFAULT 0
);

-- The same for one machine, beneath its owner's account row. No row means on.
CREATE TABLE IF NOT EXISTS machine_permissions (
  machine_id          TEXT PRIMARY KEY,
  agent_messaging_off INTEGER NOT NULL,
  updated_at          INTEGER NOT NULL,
  -- Its sessions message only each other; kept while it is off. Also added by migrate() (Q2.244).
  isolated            INTEGER NOT NULL DEFAULT 0,
  -- Whether a task's run may move to or from it (Q2.269). Also added by migrate().
  tasks_move_off      INTEGER NOT NULL DEFAULT 0
);

-- Which of its owner's devices a machine is shown to (Q1.665). No row means every one of them.
CREATE TABLE IF NOT EXISTS machine_visibility (
  machine_id TEXT PRIMARY KEY,
  listed     INTEGER NOT NULL,   -- 1: only those in machine_visible_devices
  -- Whether the owner's other machines may message its agents; NULL is nobody said, which is yes only while it is not listed.
  agents     INTEGER,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS machine_visible_devices (
  machine_id TEXT NOT NULL,
  ref        TEXT NOT NULL,      -- a device's id, or an API key's
  PRIMARY KEY (machine_id, ref)
);

-- One device's word that a key is its owner's, for one machine to check (Q1.668). Nothing here can make or read one.
CREATE TABLE IF NOT EXISTS approvals (
  user_id     TEXT    NOT NULL,
  ref         TEXT    NOT NULL,  -- a device's id, an API key's, or a machine's for its agents
  asker_key   TEXT    NOT NULL,  -- the key it was said of; a ref that changed its key is offered nothing
  machine_id  TEXT    NOT NULL,
  machine_key TEXT    NOT NULL,  -- the machine's key as the approving app holds it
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

-- One authenticator app per account; `sealed` opens only with REEMOAT_CP_SECRET_KEY. last_step: a time step is taken once.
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
  id            TEXT PRIMARY KEY,        -- pk_<hex>
  user_id       TEXT    NOT NULL,
  credential_id TEXT    NOT NULL UNIQUE,
  public_key    TEXT    NOT NULL,        -- a JWK
  algorithm     INTEGER NOT NULL,
  counter       INTEGER NOT NULL,
  name          TEXT    NOT NULL,
  created_at    INTEGER NOT NULL,
  last_used_at  INTEGER
);

CREATE INDEX IF NOT EXISTS idx_user_passkeys_user ON user_passkeys (user_id);

-- Which Google account signs this one in. The address is kept for showing only; `sub` is what is matched.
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

-- What bounds renaming to three in a day.
CREATE TABLE IF NOT EXISTS user_name_changes (
  user_id TEXT    NOT NULL,
  at      INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_user_name_changes_user ON user_name_changes (user_id, at);
