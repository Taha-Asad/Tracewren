-- Shared PostgreSQL Rate-Limit Store (FR-8.3)
-- Replaces single-process in-memory @nestjs/throttler storage with a shared,
-- multi-instance PostgreSQL bucket table accessible by bbt_app_runtime.

CREATE TABLE IF NOT EXISTS bbt_core.rate_limit_buckets (
  bucket_key    CHAR(64)       PRIMARY KEY,
  total_hits    INTEGER        NOT NULL DEFAULT 1,
  expires_at    TIMESTAMPTZ(3) NOT NULL,
  blocked_until TIMESTAMPTZ(3),
  updated_at    TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS rate_limit_buckets_expires_at_idx
  ON bbt_core.rate_limit_buckets (expires_at);

GRANT SELECT, INSERT, UPDATE, DELETE
  ON TABLE bbt_core.rate_limit_buckets
  TO bbt_app_runtime;
