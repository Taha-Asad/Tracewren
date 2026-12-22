import { IsNumberString, IsString, Length, Matches, MaxLength } from 'class-validator';

export class ReplaceAuthenticatorDto {
  @IsString()
  @MaxLength(128)
  password!: string;

  @Matches(/^[A-Za-z0-9 -]{16,24}$/, { message: 'Enter the recovery code as it was shown, for example ABCD-EFGH-JKMN-PQRS.' })
  recoveryCode!: string;

  @IsString()
  @MaxLength(128)
  totpSecret!: string;

  @IsNumberString()
  @Length(6, 6, { message: 'The code has 6 digits.' })
  totpCode!: string;
}
