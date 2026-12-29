import { IsNotEmpty, IsString, Matches, MaxLength } from 'class-validator';

export class EnrollTotpDto {
  @IsString()
  @IsNotEmpty({ message: 'TOTP secret is required.' })
  @MaxLength(128)
  totpSecret!: string;

  @IsString()
  @Matches(/^\d{6}$/, { message: 'Authenticator verification code must be 6 digits.' })
  totpCode!: string;
}
