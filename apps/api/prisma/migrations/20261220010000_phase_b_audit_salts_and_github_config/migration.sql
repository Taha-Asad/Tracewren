-- Phase B Migration 1: Additive schema parity for FR-8.5c commitment salts,
-- FR-8.5a unique audit sequence constraints, and OrganizationGithubConfig persistence.
-- Strictly non-destructive and idempotent (IF NOT EXISTS).

ALTER TABLE bbt_core.audit_events
  ADD COLUMN IF NOT EXISTS commitment_salts_json JSONB;

CREATE UNIQUE INDEX IF NOT EXISTS audit_events_org_tenant_seq_uidx
  ON bbt_core.audit_events (organization_id, tenant_seq_no);

CREATE UNIQUE INDEX IF NOT EXISTS audit_events_org_report_seq_uidx
  ON bbt_core.audit_events (organization_id, report_id, report_seq_no)
  WHERE report_id IS NOT NULL AND report_seq_no IS NOT NULL;

CREATE TABLE IF NOT EXISTS bbt_core.organization_github_configs (
  organization_id UUID PRIMARY KEY REFERENCES bbt_core.organizations(id) ON DELETE CASCADE,
  token_cipher TEXT NOT NULL DEFAULT '',
  username TEXT NOT NULL DEFAULT '',
  login TEXT NOT NULL DEFAULT '',
  avatar_url TEXT NOT NULL DEFAULT '',
  selected_repo TEXT NOT NULL DEFAULT '',
  selected_branch TEXT NOT NULL DEFAULT 'main',
  raw_config JSONB,
  updated_at TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);
