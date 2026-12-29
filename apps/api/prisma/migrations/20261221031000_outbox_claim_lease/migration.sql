-- Additive, idempotent claim lease column on notification_outbox to prevent concurrent
-- outbox dispatchers from double-sending the same PENDING row across Phase-1/Phase-2 boundaries (Audit #129 F8).
ALTER TABLE "bbt_core"."notification_outbox"
  ADD COLUMN IF NOT EXISTS "claim_expires_at" TIMESTAMPTZ(3);
