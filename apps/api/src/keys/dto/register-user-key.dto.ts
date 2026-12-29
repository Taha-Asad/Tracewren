import { IsIn, IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export class RegisterUserKeyDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(32768)
  @Matches(/-----BEGIN PGP PUBLIC KEY BLOCK-----[\s\S]+-----END PGP PUBLIC KEY BLOCK-----/, {
    message: 'publicKeyArmor must be an ASCII-armored OpenPGP public key block.',
  })
  publicKeyArmor!: string;

  @IsString()
  @Matches(/^[0-9a-f]{64}$/i, {
    message: 'fingerprint must be a 64-character RFC 9580 v6 SHA-256 hex fingerprint.',
  })
  fingerprint!: string;

  @IsOptional()
  @IsIn(['PRIMARY_SIGNING', 'ENCRYPTION_SUBKEY', 'RECOVERY'])
  keyType?: string;

  @IsOptional()
  @IsString()
  @MaxLength(65536)
  encryptedPrivateKeyBackup?: string;
}
