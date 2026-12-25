import { orgRequest } from "@/lib/api-client";
import { createReportRewrapper } from "@/lib/openpgp-v6";

export interface PendingRewrap {
  reportId: string;
  displayId: string | null;
  programSlug: string;
  reportRecipientVersion: number;
  targetRecipientSetVersion: number;
  callerCanRewrap: boolean;
}

interface Inventory {
  targetRecipientSetVersion: number;
  titleCiphertext: string;
  encryptedPayload: string;
  rejectionReasonCiphertext: string | null;
  riskRationaleCiphertext: string | null;
  guestPublicKey: string | null;
  recoveryPublicKey: string;
  defenderKeys: Array<{ userId: string; fingerprint: string; publicKeyArmor: string }>;
  messages: Array<{ id: string; lane: "RESEARCHER_ORG" | "REVIEWER_INTERNAL"; encryptedBody: string }>;
  attachments: Array<{ id: string; area?: string | null; originalFilenameCiphertext: string; encryptedFileKeyPacket: string }>;
  cvssHistory: Array<{ id: string; explanationCiphertext: string; internalNotesCiphertext: string | null }>;
  remediations: Array<{ id: string; configArtifactCiphertext: string | null; remediationNotesCiphertext: string | null }>;
  retests: Array<{ id: string; verificationNotesCiphertext: string | null }>;
  justifications: Array<{ id: string; justificationCiphertext: string }>;
}

export async function listPendingRewraps(organizationId: string): Promise<PendingRewrap[]> {
  return orgRequest<PendingRewrap[]>(organizationId, "/api/v1/rewrap/pending", { method: "GET" }, "Reports awaiting re-encryption could not be loaded");
}

export type Rewrapper = Awaited<ReturnType<typeof createReportRewrapper>>;

/**
 * FR-3.8b: re-encrypts one report's complete inventory for the program's current recipients and submits it.
 * Class B (researcher-visible) objects go to the defenders, the recovery key and the researcher's key when
 * the report has one; Class C (internal) objects go to the defenders and the recovery key only.
 */
export async function rewrapOneReport(organizationId: string, reportId: string, rewrapper: Rewrapper): Promise<void> {
  const inv = await orgRequest<Inventory>(
    organizationId,
    `/api/v1/reports/${encodeURIComponent(reportId)}/rewrap-inventory`,
    { method: "GET" },
    "The report's encrypted contents could not be loaded",
  );
  if (inv.defenderKeys.length === 0) throw new Error("No active defender key remains on this program; nobody could read the re-encrypted report.");
  const classC = [...inv.defenderKeys.map((k) => k.publicKeyArmor), inv.recoveryPublicKey];
  const classB = inv.guestPublicKey ? [...classC, inv.guestPublicKey] : classC;
  const text = (armored: string, recipients: string[]) => rewrapper.rewrapText(armored, recipients);
  const maybe = async (armored: string | null, recipients: string[]) => (armored ? (await text(armored, recipients)).armored : null);

  const payload = await text(inv.encryptedPayload, classB);
  const body = {
    targetRecipientSetVersion: inv.targetRecipientSetVersion,
    titleCiphertext: (await text(inv.titleCiphertext, classB)).armored,
    encryptedPayload: payload.armored,
    payloadBodySha256: payload.seipdv2BodySha256,
    rejectionReasonCiphertext: await maybe(inv.rejectionReasonCiphertext, classB),
    riskRationaleCiphertext: await maybe(inv.riskRationaleCiphertext, classC),
    recipients: inv.defenderKeys.map((k) => ({
      userId: k.userId,
      keyFingerprint: k.fingerprint,
      recipientLane: "CLASS_C" as const,
      wrappedSessionKey: "PKESK_EMBEDDED_IN_MESSAGE",
    })),
    rewrappedMessages: await Promise.all(
      inv.messages.map(async (m) => {
        const r = await text(m.encryptedBody, m.lane === "RESEARCHER_ORG" ? classB : classC);
        return { id: m.id, encryptedBody: r.armored, bodySha256: r.seipdv2BodySha256 };
      }),
    ),
    rewrappedAttachments: await Promise.all(
      inv.attachments.map(async (a) => {
        // DEC-048: a file kept for the team is never sealed to the researcher. An area unknown here counts as kept.
        const to = !a.area || a.area === "RESEARCHER" || a.area === "TEAM_SHARED" ? classB : classC;
        return {
          id: a.id,
          originalFilenameCiphertext: (await text(a.originalFilenameCiphertext, to)).armored,
          encryptedFileKeyPacket: await rewrapper.rewrapSessionKeyPacket(a.encryptedFileKeyPacket, to),
        };
      }),
    ),
    rewrappedCvssHistory: await Promise.all(
      inv.cvssHistory.map(async (c) => ({
        id: c.id,
        explanationCiphertext: (await text(c.explanationCiphertext, classB)).armored,
        internalNotesCiphertext: await maybe(c.internalNotesCiphertext, classC),
      })),
    ),
    rewrappedRemediations: await Promise.all(
      inv.remediations.map(async (r) => ({
        id: r.id,
        configArtifactCiphertext: await maybe(r.configArtifactCiphertext, classC),
        remediationNotesCiphertext: await maybe(r.remediationNotesCiphertext, classC),
      })),
    ),
    rewrappedRetestEvidence: await Promise.all(
      inv.retests.map(async (r) => ({ id: r.id, verificationNotesCiphertext: await maybe(r.verificationNotesCiphertext, classB) })),
    ),
    rewrappedJustifications: await Promise.all(
      inv.justifications.map(async (j) => ({ id: j.id, justificationCiphertext: (await text(j.justificationCiphertext, classC)).armored })),
    ),
  };
  await orgRequest(organizationId, `/api/v1/reports/${encodeURIComponent(reportId)}/rewrap`, { method: "POST", body }, "The re-encrypted report was refused");
}
