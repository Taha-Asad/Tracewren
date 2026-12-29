import { IsString, Matches } from 'class-validator';

export class StepUpMfaDto {
  @IsString()
  @Matches(/^\d{6}$/, { message: 'Authenticator verification code must be 6 digits.' })
  totpCode!: string;
}
