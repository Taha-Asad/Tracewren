import type { SealedFile } from "@/lib/attachments-client";
import { computeUtf8Sha256Hex, encryptForRecipients } from "@/lib/openpgp-v6";
import type { Keyring } from "@/lib/keyring";

export interface ResearcherMessage { id: string; senderActorType: string; encryptedBody: string; createdAt: string }
export interface ResearcherFix {
  id: string;
  attemptNo: number;
  status: string;
  commitSha?: string | null;
  targetBranch?: string | null;
  deploymentEnv?: string | null;
  deployedVersion?: string | null;
  deployedAt?: string | null;
}
export interface ResearcherScore { id: string; newVector: string; newScore: number | string; explanationCiphertext: string | null; createdAt: string }

/** What the server gives the person who sent the report, with or without an account (RESEARCHER_REPORT_SELECT). */
export interface ResearcherReport {
  id: string;
  displayId?: string | null;
  state: string;
  stateVersion: number;
  program: { slug: string; name?: string };
  operationalLabel?: string;
  assetScope?: string;
  createdAt?: string;
  updatedAt?: string;
  guestPublicKey: string | null;
  cvssScore?: number | string | null;
  cvssSuggested?: number | string | null;
  infoTimeoutDue?: string | null;
  retestTimeoutDue?: string | null;
  titleCiphertext: string;
  encryptedPayload: string;
  rejectionReasonCiphertext?: string | null;
  acknowledgment?: { displayName: string; status: "REQUESTED" | "PUBLISHED" | "DECLINED" } | null;
  messages?: ResearcherMessage[];
  remediations?: ResearcherFix[];
  cvssHistory?: ResearcherScore[];
}

export type ResearcherAction = "POST_COMMENT" | "WITHDRAW_REPORT" | "VERIFIED_RESEARCHER" | "RETEST_FAILED" | "REQUEST_CREDIT";
export interface ActionInput { text?: string; remediationRecordId?: string; creditName?: string }

export const DONE_WORDS: Record<ResearcherAction, string> = {
  POST_COMMENT: "Sent and sealed.",
  WITHDRAW_REPORT: "The report is withdrawn.",
  VERIFIED_RESEARCHER: "Thank you. The fix is recorded as verified by you.",
  RETEST_FAILED: "Sent. The report went back to the team.",
  REQUEST_CREDIT: "Asked. Nothing is public until the program agrees.",
};

/** One researcher's session with one report, however they proved it is theirs. */
export interface ResearcherCase {
  report: ResearcherReport;
  busy: boolean;
  error: string | null;
  notice: string | null;
  /** Resolves to false, with the reason in `error`, when nothing was sent. */
  act: (action: ResearcherAction, input?: ActionInput) => Promise<boolean>;
  listFiles: () => Promise<SealedFile[]>;
  addFile: (file: File) => Promise<void>;
}

/** Seals what the researcher wrote to the team and to their own key, so both sides can read it later. */
export async function sealForTeam(report: ResearcherReport, keyring: Keyring, text: string): Promise<{ armored: string; sha256: string }> {
  if (!report.guestPublicKey) throw new Error("This report has no key of yours on file, so nothing was sent.");
  const sealed = await encryptForRecipients({ plaintext: text, recipientPublicKeysArmored: [...keyring.publicKeys, report.guestPublicKey] });
  return { armored: sealed.armored, sha256: sealed.seipdv2BodySha256 };
}

/** What an action signs or sends besides its name: the sealed text, or the public name asked for. */
export async function prepareAction(report: ResearcherReport, keyring: () => Promise<Keyring>, input: ActionInput) {
  if (input.creditName !== undefined) {
    const creditName = input.creditName.trim();
    return { creditName, payloadSha256: await computeUtf8Sha256Hex(creditName) };
  }
  if (input.text === undefined) return { payloadSha256: null };
  const sealed = await sealForTeam(report, await keyring(), input.text.trim());
  return { encryptedBody: sealed.armored, payloadSha256: sealed.sha256 };
}
