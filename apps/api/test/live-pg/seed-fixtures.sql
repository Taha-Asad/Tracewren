-- Two tenants (A, B) with one user, membership, program, report and discussion message each.
-- Run as the container superuser (bypasses RLS) by test/live-pg/run-live-pg.sh.
\set ON_ERROR_STOP 1
INSERT INTO bbt_core.organizations (id, name, slug) VALUES
  ('00000000-0000-4000-8000-00000000000a', 'Tenant A', 'tenant-a'),
  ('00000000-0000-4000-8000-00000000000b', 'Tenant B', 'tenant-b');
INSERT INTO bbt_core.users (id, email) VALUES
  ('00000000-0000-4000-8000-0000000000a9', 'a@tenant-a.test'),
  ('00000000-0000-4000-8000-0000000000b9', 'b@tenant-b.test');
INSERT INTO bbt_core.user_memberships (organization_id, user_id, role) VALUES
  ('00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-0000000000a9', 'ORG_OWNER'),
  ('00000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-0000000000b9', 'ORG_OWNER');
INSERT INTO bbt_core.programs (id, organization_id, name, slug, recovery_public_key, policy_markdown) VALUES
  ('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-00000000000a', 'A', 'prog-a', 'k', 'p'),
  ('00000000-0000-4000-8000-0000000000b2', '00000000-0000-4000-8000-00000000000b', 'B', 'prog-b', 'k', 'p');
INSERT INTO bbt_core.reports (id, organization_id, program_id, operational_label, asset_scope, title_ciphertext, encrypted_payload, payload_body_sha256) VALUES
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-0000000000a2', 'INJECTION_VULNERABILITY', 'a', 'c', 'c', repeat('0', 64)),
  ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-0000000000b2', 'INJECTION_VULNERABILITY', 'b', 'c', 'c', repeat('0', 64));
INSERT INTO bbt_core.discussion_messages (id, report_id, sender_actor_type, lane, encrypted_body, body_sha256) VALUES
  (gen_random_uuid(), '00000000-0000-4000-8000-0000000000a1', 'DEFENDER', 'RESEARCHER_ORG', 'x', repeat('0', 64)),
  (gen_random_uuid(), '00000000-0000-4000-8000-0000000000b1', 'DEFENDER', 'RESEARCHER_ORG', 'x', repeat('0', 64));
