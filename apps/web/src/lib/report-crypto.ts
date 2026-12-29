import { fetchDiscussionEncryptionTargets } from "@/components/workspace/storage";
import { loadReportKeyring } from "@/lib/keyring";
import { encryptForRecipients } from "@/lib/openpgp-v6";

/**
 * Who may read an encrypted report note.
 * - "researcher": Class B, readable by the submitting researcher, the program's recipients and the recovery key.
 * - "internal": Class C, readable by the program's recipients and the recovery key only.
 */
export type ReportNoteAudience = "researcher" | "internal";

export interface EncryptedReportNote {
  armored: string;
  seipdv2BodySha256: string;
  recipientSetVersion: number;
}

/**
 * Encrypts a triage note in the browser for the report's current keyring. Fails closed: a missing
 * keyring, or a researcher-visible note on a report with no researcher key, throws instead of
 * silently narrowing who can read it.
 */
export async function encryptReportNote(params: {
  reportId: string;
  organizationId: string;
  audience: ReportNoteAudience;
  plaintext: string;
}): Promise<EncryptedReportNote> {
  const text = params.plaintext.trim();
  if (!text) throw new Error("Write the note before submitting.");
  const keyring = await loadReportKeyring(params.organizationId, params.reportId);

  const recipients = [...keyring.publicKeys];
  if (params.audience === "researcher") {
    const targets = await fetchDiscussionEncryptionTargets(params.reportId, params.organizationId);
    if (!targets.guestPublicKey) {
      throw new Error("This report has no researcher encryption key on file, so a researcher-visible note cannot be sent.");
    }
    recipients.push(targets.guestPublicKey);
  }
  const encrypted = await encryptForRecipients({ plaintext: text, recipientPublicKeysArmored: recipients });
  return { ...encrypted, recipientSetVersion: keyring.recipientSetVersion };
}
