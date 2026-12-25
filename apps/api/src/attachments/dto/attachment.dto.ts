import { IsIn, IsISO8601, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator';
import { TEAM_FILE_AREAS, type TeamFileArea } from '../file-areas.js';

export const MAX_ATTACHMENT_BYTES = 26_214_400; // 25 MiB per SRS FR-3.5b
export const MAX_ATTACHMENTS_PER_REPORT = 10;

export class ReserveAttachmentUploadDto {
  @IsInt()
  @Min(1)
  @Max(MAX_ATTACHMENT_BYTES)
  exactCiphertextBytes!: number;

  @IsString()
  @Matches(/^[a-fA-F0-9]{64}$/, { message: 'ciphertextSha256 must be a 64-character hex SHA-256 digest' })
  ciphertextSha256!: string;

  @IsOptional()
  @IsUUID('4')
  submissionSessionId?: string;
}

/** The team says which area a file is for (DEC-048). A researcher cannot: theirs is always RESEARCHER. */
export class TeamReserveAttachmentDto extends ReserveAttachmentUploadDto {
  @IsOptional()
  @IsIn(TEAM_FILE_AREAS)
  area?: TeamFileArea;
}

export class CommitAttachmentDto {
  @IsUUID('4')
  reservationId!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(8192)
  originalFilenameCiphertext!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(16384)
  encryptedFileKeyPacket!: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  mimeType?: string;
}

/** Proof fields of a guest upload (FR-1.6f); the signature itself is in the X-Guest-Signature header. */
export class GuestReserveAttachmentDto extends ReserveAttachmentUploadDto {
  @IsInt()
  @Min(1)
  stateVersion!: number;

  @Matches(/^[a-f0-9]{32}$/i)
  nonce!: string;

  @IsISO8601()
  issuedAt!: string;

  @IsISO8601()
  expiresAt!: string;
}

export class GuestCommitAttachmentDto extends CommitAttachmentDto {
  @IsInt()
  @Min(1)
  stateVersion!: number;

  @Matches(/^[a-f0-9]{32}$/i)
  nonce!: string;

  @IsISO8601()
  issuedAt!: string;

  @IsISO8601()
  expiresAt!: string;
}
