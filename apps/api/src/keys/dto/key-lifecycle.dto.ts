import {
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class RotateRecoveryKeyDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(32768)
  newRecoveryPublicKeyArmor!: string;

  @IsOptional()
  @IsString()
  @Matches(/^[a-fA-F0-9]{64}$/, { message: 'expectedFingerprint must be a 64-character hex SHA-256 fingerprint' })
  expectedFingerprint?: string;
}

export class RewrapRecipientEntryDto {
  @IsOptional()
  @IsUUID('4')
  userId?: string | null;

  @IsString()
  @Matches(/^[a-fA-F0-9]{64}$/, { message: 'keyFingerprint must be a 64-character hex SHA-256 fingerprint' })
  keyFingerprint!: string;

  @IsIn(['CLASS_B', 'CLASS_C'])
  recipientLane!: 'CLASS_B' | 'CLASS_C';

  @IsString()
  @IsNotEmpty()
  @MaxLength(8192)
  wrappedSessionKey!: string;
}

export class RewrapMessageEntryDto {
  @IsUUID('4')
  id!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(200000)
  encryptedBody!: string;

  @IsString()
  @Matches(/^[a-fA-F0-9]{64}$/, { message: 'bodySha256 must be a 64-character hex SHA-256 digest' })
  bodySha256!: string;
}

export class RewrapAttachmentEntryDto {
  @IsUUID('4')
  id!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(8192)
  originalFilenameCiphertext!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(16384)
  encryptedFileKeyPacket!: string;
}

export class RewrapCvssHistoryEntryDto {
  @IsUUID('4')
  id!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(65536)
  explanationCiphertext!: string;

  @IsOptional()
  @IsString()
  @MaxLength(65536)
  internalNotesCiphertext?: string | null;
}

export class RewrapRemediationEntryDto {
  @IsUUID('4')
  id!: string;

  @IsOptional()
  @IsString()
  @MaxLength(262144)
  configArtifactCiphertext?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(65536)
  remediationNotesCiphertext?: string | null;
}

export class RewrapRetestEvidenceEntryDto {
  @IsUUID('4')
  id!: string;

  @IsOptional()
  @IsString()
  @MaxLength(65536)
  verificationNotesCiphertext?: string | null;
}

export class RewrapJustificationEntryDto {
  @IsUUID('4')
  id!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(65536)
  justificationCiphertext!: string;
}

export class RewrapReportDto {
  @IsInt()
  @Min(1)
  targetRecipientSetVersion!: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(65536)
  titleCiphertext!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(524288)
  encryptedPayload!: string;

  @IsString()
  @Matches(/^[a-fA-F0-9]{64}$/, { message: 'payloadBodySha256 must be a 64-character hex SHA-256 digest' })
  payloadBodySha256!: string;

  // Required (re-wrapped) exactly when the report already holds them.
  @IsOptional()
  @IsString()
  @MaxLength(65536)
  rejectionReasonCiphertext?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(65536)
  riskRationaleCiphertext?: string | null;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => RewrapRecipientEntryDto)
  recipients!: RewrapRecipientEntryDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => RewrapMessageEntryDto)
  rewrappedMessages?: RewrapMessageEntryDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => RewrapAttachmentEntryDto)
  rewrappedAttachments?: RewrapAttachmentEntryDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => RewrapCvssHistoryEntryDto)
  rewrappedCvssHistory?: RewrapCvssHistoryEntryDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => RewrapRemediationEntryDto)
  rewrappedRemediations?: RewrapRemediationEntryDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => RewrapRetestEvidenceEntryDto)
  rewrappedRetestEvidence?: RewrapRetestEvidenceEntryDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => RewrapJustificationEntryDto)
  rewrappedJustifications?: RewrapJustificationEntryDto[];
}
