import { IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class CreateSubmissionSessionDto {
  @IsUUID('4', { message: 'organizationId must be a valid UUIDv4' })
  @IsNotEmpty()
  organizationId!: string;

  @IsUUID('4', { message: 'programId must be a valid UUIDv4' })
  @IsNotEmpty()
  programId!: string;

  @IsString()
  @IsNotEmpty({ message: 'turnstileToken is required' })
  @MaxLength(4096)
  turnstileToken!: string;

  @IsOptional()
  @IsString()
  @MaxLength(256)
  inviteToken?: string;
}
