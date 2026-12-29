import { IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export class AssessCvssDto {
  @IsString()
  @IsNotEmpty({ message: 'CVSS 3.1 vector string is required.' })
  @MaxLength(256)
  vector!: string;

  @IsString()
  @IsNotEmpty({ message: 'Class B researcher-visible explanationCiphertext is required (FR-4.4).' })
  @MaxLength(65536)
  explanationCiphertext!: string;

  @IsOptional()
  @IsString()
  @MaxLength(65536)
  internalNotesCiphertext?: string;

  @IsString()
  @Matches(/^[0-9a-f]{64}$/i, { message: 'seipdv2BodySha256 must be a 64-character SHA-256 hex digest.' })
  seipdv2BodySha256!: string;
}
