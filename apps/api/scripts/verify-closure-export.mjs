#!/usr/bin/env node
// Standalone offline verifier for bbt-closure-export-v1 (SRS FR-7.7b). No database, no dependencies.
// Usage: node verify-closure-export.mjs certificate.json <checkpoint-public-key-hex | checkpoint-keys.json>
import { createHash, createPublicKey, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const REDACTED = '[REDACTED]';
const CHAIN_FIELDS = [
  'report_id', 'report_seq_no', 'state_version', 'operational_label', 'cvss_vector', 'cvss_score', 'actor_role_category',
  'actor_commitment', 'action', 'from_state', 'to_state', 'remediation_record_id', 'remediation_attempt_no', 'deployment_env',
  'deployed_version', 'asset_scope_commitment', 'evidence_commitment', 'justification_seipdv2_sha256', 'timestamp_iso8601',
  'prev_report_chain_hash',
];

export function jcs(value) {
  if (Array.isArray(value)) return `[${value.map(jcs).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).filter((k) => value[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${jcs(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}
const sha256 = (text) => createHash('sha256').update(text, 'utf8').digest('hex');
const commit = (field, salt, value) => sha256(jcs({ domain: 'bbt-commit-v1', field, salt_hex: salt, value }));

function signed(payload, signatureHex, publicKeyHex) {
  if (!/^[0-9a-f]{128}$/i.test(signatureHex ?? '')) return false;
  const key = createPublicKey({ key: Buffer.from(`302a300506032b6570032100${publicKeyHex}`, 'hex'), format: 'der', type: 'spki' });
  return verify(null, Buffer.from(jcs(payload), 'utf8'), key, Buffer.from(signatureHex, 'hex'));
}

/** keys: { [checkpoint_key_id]: public_key_hex }. Returns every failed check, not only the first. */
export function verifyClosureExport(doc, keys) {
  const errors = [];
  const check = (ok, text) => { if (!ok) errors.push(text); };
  if (doc?.schema !== 'bbt-closure-export-v1') return { valid: false, errors: ['Not a bbt-closure-export-v1 document.'], fields: {} };
  const { summary, report_chain: chain, unredacted_salts: salts, terminal_checkpoint_receipt: terminal } = doc.export_payload;
  const { signature_hex: receiptSignature, ...receipt } = terminal;

  const exportKey = keys[doc.export_signature.checkpoint_key_id];
  check(exportKey && signed(doc.export_payload, doc.export_signature.signature_hex, exportKey), 'The export signature is not valid.');
  const receiptKey = keys[receipt.checkpoint_key_id];
  check(receiptKey && signed(receipt, receiptSignature, receiptKey), 'The checkpoint receipt signature is not valid.');

  let previous = '0'.repeat(64);
  chain.forEach((event, i) => {
    const inputs = Object.fromEntries(CHAIN_FIELDS.map((f) => [f, event[f] ?? null]));
    check(event.report_seq_no === i + 1, `Event ${i + 1} is out of order.`);
    check(event.report_id === summary.report_id, `Event ${i + 1} belongs to another report.`);
    check(event.prev_report_chain_hash === previous, `Event ${i + 1} does not follow the one before it.`);
    check(sha256(jcs(inputs)) === event.report_chain_hash, `Event ${i + 1} was changed.`);
    previous = event.report_chain_hash;
  });
  const last = chain.at(-1);
  check(receipt.report_id === summary.report_id && receipt.report_seq_no === String(chain.length) && receipt.report_chain_hash === last?.report_chain_hash, 'The receipt does not match the last event.');
  check(receipt.organization_slug === summary.organization_slug, 'The receipt names another organization.');

  const m = summary.closure_report_seq_no;
  const closure = Number.isInteger(m) && m >= 1 && m <= chain.length ? chain[m - 1] : null;
  check(closure, 'The closing event is missing.');
  const fields = {};
  if (closure) {
    check(summary.submitted_at === chain[0].timestamp_iso8601, 'submitted_at differs from the first event.');
    check(summary.closed_at === closure.timestamp_iso8601, 'closed_at differs from the closing event.');
    check(summary.terminal_state === closure.to_state && closure.from_state !== closure.to_state, 'terminal_state differs from the closing event.');
    for (const f of ['operational_label', 'cvss_vector', 'cvss_score', 'remediation_attempt_no', 'deployment_env', 'deployed_version']) {
      check(summary[f] === closure[f], `${f} differs from the closing event.`);
    }
    for (const e of chain.slice(m)) {
      check(e.from_state === summary.terminal_state && e.to_state === summary.terminal_state, `Event ${e.report_seq_no} changed the state after closing.`);
    }
    if (summary.asset_scope === REDACTED) fields.asset_scope = 'COMMITMENT_VERIFIED_VALUE_REDACTED';
    else {
      check(commit('asset_scope', salts.asset_salt_hex, summary.asset_scope) === closure.asset_scope_commitment, 'asset_scope does not match its commitment.');
      fields.asset_scope = 'VERIFIED';
    }
    if (summary.commit_sha === REDACTED || summary.branch_name === REDACTED) fields.evidence = 'COMMITMENT_VERIFIED_VALUE_REDACTED';
    else {
      const evidence = { evidence_type: summary.evidence_type, commit_sha: summary.commit_sha, branch_name: summary.branch_name, config_hash: summary.config_hash };
      check(commit('evidence', salts.evidence_salt_hex, evidence) === closure.evidence_commitment, 'The fix evidence does not match its commitment.');
      fields.evidence = 'VERIFIED';
    }
  }
  return { valid: errors.length === 0, errors, fields };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [file, keyArg] = process.argv.slice(2);
  if (!file || !keyArg) {
    console.error('Usage: node verify-closure-export.mjs certificate.json <public-key-hex | checkpoint-keys.json>');
    process.exit(2);
  }
  const doc = JSON.parse(readFileSync(file, 'utf8'));
  const keys = /^[0-9a-f]{64}$/i.test(keyArg)
    ? { [doc.export_signature.checkpoint_key_id]: keyArg, [doc.export_payload.terminal_checkpoint_receipt.checkpoint_key_id]: keyArg }
    : Object.fromEntries(JSON.parse(readFileSync(keyArg, 'utf8')).keys.map((k) => [k.checkpoint_key_id, k.public_key_hex]));
  const result = verifyClosureExport(doc, keys);
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.valid ? 0 : 1);
}
