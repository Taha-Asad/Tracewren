import { ArrayMaxSize, IsArray, IsEmail, IsOptional, IsString, IsUUID, Length, MaxLength } from 'class-validator';

export class CompleteOnboardingDto {
  @IsUUID('4', { message: 'Organization ID must be a valid UUIDv4.' })
  organizationId: string;

  @IsOptional()
  @IsString({ message: 'Domain must be a string.' })
  @MaxLength(255)
  domain?: string;

  @IsOptional()
  @IsString({ message: 'TOTP secret must be a string.' })
  @MaxLength(128)
  totpSecret?: string;

  @IsOptional()
  @IsString({ message: 'TOTP code must be a string.' })
  @Length(6, 6, { message: 'TOTP code must be 6 digits.' })
  totpCode?: string;

  @IsOptional()
  @IsString({ message: 'Recovery public key must be an ASCII-armored OpenPGP v6 key.' })
  @MaxLength(20000)
  recoveryPublicKey?: string;

  /** What setup asks about the first program (G-15). Left out fields keep their current value. */
  @IsOptional()
  @IsString()
  @Length(2, 120, { message: 'The program name has 2 to 120 characters.' })
  programName?: string;

  @IsOptional()
  @IsEmail({}, { message: 'Enter a valid contact email address.' })
  @MaxLength(254)
  contactEmail?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(255, { each: true })
  inScope?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(255, { each: true })
  outOfScope?: string[];
}
