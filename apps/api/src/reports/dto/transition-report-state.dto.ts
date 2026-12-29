import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator';
import { RejectionCode, ReportState } from '@prisma/client';

export class TransitionReportStateDto {
  @IsEnum(ReportState, { message: 'targetState must be a valid 15-state ReportState.' })
  targetState!: ReportState;

  @IsInt({ message: 'expectedStateVersion must be an integer.' })
  @Min(1)
  expectedStateVersion!: number;

  @IsOptional()
  @IsEnum(RejectionCode)
  rejectionCode?: RejectionCode;

  @IsOptional()
  @IsString()
  @MaxLength(65536)
  rejectionReasonCiphertext?: string;

  @IsOptional()
  @IsUUID('4')
  duplicateOfReportId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(65536)
  riskRationaleCiphertext?: string;

  @IsOptional()
  @IsDateString()
  riskReviewDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(65536)
  auditJustificationCiphertext?: string;

  @IsOptional()
  @IsString()
  @MaxLength(65536)
  verificationNotesCiphertext?: string;

  @IsOptional()
  @IsBoolean()
  verifierAuthoredFix?: boolean;

  @IsOptional()
  @IsUUID('4')
  remediationRecordId?: string;
}
