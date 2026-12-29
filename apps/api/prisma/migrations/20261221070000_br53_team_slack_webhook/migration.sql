-- BR-5.3: Slack-compatible team notifications (Class A metadata only). Expand only, idempotent.
-- The webhook URL is a bearer secret, stored as an AES-256-GCM envelope.
ALTER TABLE "bbt_core"."organizations" ADD COLUMN IF NOT EXISTS "slack_webhook_cipher" TEXT;
-- Outbox rows are EMAIL (one per recipient) or SLACK (one per event, sent to the organization's webhook).
ALTER TABLE "bbt_core"."notification_outbox" ADD COLUMN IF NOT EXISTS "channel" TEXT NOT NULL DEFAULT 'EMAIL';
