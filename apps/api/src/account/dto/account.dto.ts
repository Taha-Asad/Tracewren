import { IsEmail, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class RequestPasswordResetDto {
  @IsEmail({}, { message: 'Enter a valid email address.' })
  @MaxLength(254)
  email!: string;
}

export class ConfirmPasswordResetDto {
  @Matches(/^[0-9a-f]{64}$/, { message: 'This reset link is invalid or has expired.' })
  token!: string;

  @IsString()
  @MinLength(12, { message: 'Use at least 12 characters.' })
  @MaxLength(128, { message: 'Use at most 128 characters.' })
  newPassword!: string;
}

/** SCR-09 /auth/register: a researcher (HUNTER) account. The public key is generated in the browser. */
export class RegisterResearcherDto {
  @IsEmail({}, { message: 'Enter a valid email address.' })
  @MaxLength(254)
  email!: string;

  @IsString()
  @MinLength(12, { message: 'Use at least 12 characters.' })
  @MaxLength(128, { message: 'Use at most 128 characters.' })
  password!: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  fullName?: string;

  @IsString()
  @MaxLength(16_384)
  publicKeyArmor!: string;

  @Matches(/^[0-9a-fA-F]{64}$/, { message: 'fingerprint must be the 64-character v6 key fingerprint.' })
  fingerprint!: string;

  /** Versions the person ticked. Required only once the matching document is published. */
  @IsOptional()
  @IsString()
  @MaxLength(40)
  acceptedTermsVersion?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  acceptedPrivacyVersion?: string;
}
