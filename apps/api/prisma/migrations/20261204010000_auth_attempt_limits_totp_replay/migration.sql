ALTER TABLE bbt_core.users
  ADD COLUMN IF NOT EXISTS last_totp_counter INTEGER;

CREATE TABLE IF NOT EXISTS bbt_core.auth_login_attempt_buckets (
  key_hash CHAR(64) PRIMARY KEY,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  window_started_at TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS auth_login_attempt_buckets_updated_at_idx
  ON bbt_core.auth_login_attempt_buckets (updated_at);
