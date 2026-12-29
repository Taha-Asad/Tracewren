import { IsInt, IsNotEmpty, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { MAX_EXPIRES_DAYS, MAX_SIGNED_MANIFEST_BYTES } from './security-txt.manifest.js';

export class CreateSecurityTxtDraftDto {
  @IsInt()
  @Min(1)
  @Max(MAX_EXPIRES_DAYS)
  expiresInDays!: number;
}

export class PublishSecurityTxtDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_SIGNED_MANIFEST_BYTES)
  @Matches(/^\s*-----BEGIN PGP SIGNED MESSAGE-----[\s\S]+-----END PGP SIGNATURE-----\s*$/, {
    message: 'signedManifest must be an OpenPGP cleartext-signed message.',
  })
  signedManifest!: string;
}
