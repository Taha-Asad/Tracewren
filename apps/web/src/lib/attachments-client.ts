import { readApiError } from "./api-client";
import { decryptBinaryAttachment, encryptBinaryForRecipients, encryptForRecipients } from "./openpgp-v6";

/** FR-3.5b: the largest sealed file the server takes. */
export const MAX_FILE_BYTES = 25 * 1024 * 1024;

export interface SealedFile {
  id: string;
  fileBytes: number;
  ciphertextSha256: string;
  originalFilenameCiphertext: string | null;
  encryptedFileKeyPacket: string | null;
  downloadUrl: string | null;
  createdAt: string;
  /** Null on a file older than the areas; those are all shared with the researcher. */
  area?: string | null;
  /** The configuration fix this file proves. Only the team is told. */
  remediationRecordId?: string | null;
}
/** DEC-048: what a team file is for. Only TEAM_SHARED ever reaches the researcher. */
export type TeamFileArea = "TEAM_SHARED" | "TEAM_ONLY" | "FIX_PROOF";
export const isFromResearcher = (file: SealedFile) => !file.area || file.area === "RESEARCHER";

export interface ReserveBody { exactCiphertextBytes: number; ciphertextSha256: string }
export interface CommitBody { reservationId: string; originalFilenameCiphertext: string; encryptedFileKeyPacket: string }

/** How one kind of caller (team, signed-in researcher or guest) asks for an upload and confirms it. */
export interface FileChannel {
  reserve: (body: ReserveBody) => Promise<Response>;
  commit: (body: CommitBody) => Promise<Response>;
}

/**
 * FR-3.5b: seals the file and its name in this browser, reserves an exact upload slot, sends the ciphertext straight
 * to storage and confirms it. The server never sees the file, its name or its key. Returns the id of the stored file.
 */
export async function sealAndUploadFile(channel: FileChannel, file: File, recipientPublicKeysArmored: string[]): Promise<string> {
  if (file.size === 0) throw new Error("This file is empty.");
  if (file.size > MAX_FILE_BYTES) throw new Error("This file is larger than 25 MiB. Send a smaller one, or a part of it.");
  const sealed = await encryptBinaryForRecipients({
    bytes: new Uint8Array(await file.arrayBuffer()),
    fileName: file.name,
    mimeType: file.type || "application/octet-stream",
    recipientPublicKeysArmored,
  });
  const name = await encryptForRecipients({ plaintext: file.name, recipientPublicKeysArmored });

  const reserved = await channel.reserve({ exactCiphertextBytes: sealed.ciphertextBytes.byteLength, ciphertextSha256: sealed.ciphertextSha256 });
  if (!reserved.ok) throw new Error(await readApiError(reserved, "No space could be set aside for the file"));
  const slot = (await reserved.json()) as { reservationId: string; uploadUrl: string; requiredHeaders: Record<string, string> };

  const put = await fetch(slot.uploadUrl, { method: "PUT", headers: slot.requiredHeaders, body: new Blob([sealed.ciphertextBytes as BlobPart], { type: "application/octet-stream" }) });
  if (!put.ok) throw new Error(`The upload did not finish (${put.status}). Try again.`);

  const done = await channel.commit({ reservationId: slot.reservationId, originalFilenameCiphertext: name.armored, encryptedFileKeyPacket: sealed.encryptedFileKeyPacket });
  if (!done.ok) throw new Error(await readApiError(done, "The file was not added"));
  return ((await done.json()) as { attachment: { id: string } }).attachment.id;
}

/** Downloads a sealed file, checks its fingerprint, opens it here and saves it. Returns the name it was saved under. */
export async function openSealedFile(file: SealedFile, unlockedKey: string): Promise<string> {
  if (!file.downloadUrl || !file.encryptedFileKeyPacket) throw new Error("You do not have access to this file.");
  // The storage does not let the page read its refusals, so they arrive here as a network failure without a reason.
  const res = await fetch(file.downloadUrl, { cache: "no-store" }).catch(() => { throw new Error("The file storage did not answer. Check your connection and try again."); });
  if (!res.ok) throw new Error(`The download failed (${res.status}). Try again.`);
  const out = await decryptBinaryAttachment({ ciphertextBytes: new Uint8Array(await res.arrayBuffer()), ciphertextSha256: file.ciphertextSha256, encryptedFileKeyPacket: file.encryptedFileKeyPacket, privateKeyArmored: unlockedKey, passphrase: "" });
  const url = URL.createObjectURL(new Blob([out.bytes as BlobPart], { type: out.mimeType || "application/octet-stream" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = out.fileName || `file-${file.id.slice(0, 8)}`;
  a.click();
  // Some browsers start the download a moment later, so the address stays valid for a while.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return a.download;
}
