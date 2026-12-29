-- FR-1.3b / SCR-09: single-use password reset tokens (only the SHA-256 of the emailed token is stored).
CREATE TABLE IF NOT EXISTS "bbt_core"."password_reset_tokens" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "used_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "password_reset_tokens_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "password_reset_tokens_token_hash_key" ON "bbt_core"."password_reset_tokens"("token_hash");
CREATE INDEX IF NOT EXISTS "password_reset_tokens_user_id_idx" ON "bbt_core"."password_reset_tokens"("user_id");
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'password_reset_tokens_user_id_fkey') THEN
    ALTER TABLE "bbt_core"."password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_user_id_fkey"
      FOREIGN KEY ("user_id") REFERENCES "bbt_core"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
GRANT SELECT, INSERT, UPDATE, DELETE ON bbt_core.password_reset_tokens TO bbt_app_runtime;

-- FR-3.3a: the registered researcher key a report was submitted with (expand only; nullable for guests).
ALTER TABLE "bbt_core"."reports" ADD COLUMN IF NOT EXISTS "submitter_key_id" UUID;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reports_submitter_key_id_fkey') THEN
    ALTER TABLE "bbt_core"."reports" ADD CONSTRAINT "reports_submitter_key_id_fkey"
      FOREIGN KEY ("submitter_key_id") REFERENCES "bbt_core"."user_keys"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
