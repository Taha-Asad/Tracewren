import { ArrayMaxSize, IsArray, IsBoolean, IsEmail, IsIn, IsInt, IsNotEmpty, IsNumber, IsObject, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export class CreateProgramDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  name?: string;

  @IsString()
  @MaxLength(80)
  slug!: string;

  @IsOptional()
  @IsString()
  visibility?: string;

  @IsOptional()
  @IsString()
  @MaxLength(10000)
  safeHarborPolicy?: string;

  // FR-2.4 structured scope: one asset per entry (URL, host, app identifier or description).
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(300, { each: true })
  inScope?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(300, { each: true })
  outOfScope?: string[];

  @IsOptional()
  @IsEmail({}, { message: 'Enter a valid contact email address.' })
  @MaxLength(254)
  contactEmail?: string;

  @IsOptional()
  @IsString()
  organizationId?: string;

  @IsOptional()
  @IsString()
  orgSlug?: string;
}

export class CreateWorkspaceReportDto {
  @IsOptional()
  @IsString()
  organizationId?: string;

  @IsOptional()
  @IsString()
  orgSlug?: string;

  @IsOptional()
  @IsString()
  programSlug?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50000)
  summary?: string;

  @IsOptional()
  @IsString()
  severity?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(10)
  cvss?: number;

  @IsOptional()
  @IsString()
  cvssVector?: string;

  @IsOptional()
  @IsString()
  targetAsset?: string;

  @IsOptional()
  @IsString()
  reporter?: string;

  @IsOptional()
  @IsString()
  assignedDefenderEmail?: string;
}

export class AssignDefenderDto {
  @IsOptional()
  @IsString()
  defenderId?: string;

  @IsOptional()
  @IsString()
  defenderEmail?: string;

  @IsOptional()
  @IsString()
  defenderName?: string;
}

export class PostDiscussionDto {
  @IsString()
  @MaxLength(20000)
  content!: string;

  @IsInt()
  @Min(1)
  recipientSetVersion!: number;

  @IsOptional()
  @IsString()
  lane?: string;

  @IsOptional()
  @IsString()
  reportTitle?: string;

  @IsOptional()
  @IsString()
  senderName?: string;

  @IsOptional()
  @IsString()
  senderRole?: string;

  @IsOptional()
  @IsString()
  senderActorType?: string;
}

export class PostRemediationDto {
  @IsOptional()
  @IsNumber()
  attemptNo?: number;

  // FR-6.1: VERIFIED / FAILED come only from audited retest closures, SUPERSEDED only from the lifecycle.
  @IsOptional()
  @IsIn(['PROPOSED', 'DEPLOYED'])
  status?: string;

  @IsOptional()
  @IsIn(['CODE_COMMIT', 'CONFIG_INFRASTRUCTURE', 'CONFIG_SNAPSHOT'])
  evidenceType?: 'CODE_COMMIT' | 'CONFIG_INFRASTRUCTURE' | 'CONFIG_SNAPSHOT';

  @IsOptional()
  @IsString()
  @MaxLength(64)
  commitSha?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  targetBranch?: string;

  /** Where to look for the commit, and an optional token for this one check. Neither is stored. */
  @IsOptional()
  @IsString()
  @MaxLength(256)
  repoName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  githubToken?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  deploymentEnv?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  deployedVersion?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  configHash?: string;

  @IsOptional()
  @IsString()
  @MaxLength(262144)
  configArtifactCiphertext?: string;

  @IsOptional()
  @IsString()
  @MaxLength(65536)
  remediationNotesCiphertext?: string;
}

export class SaveOrgGithubDto {
  @IsOptional()
  @IsBoolean()
  connected?: boolean;

  @IsOptional()
  @IsString()
  token?: string;

  @IsOptional()
  @IsString()
  selectedRepo?: string;

  @IsOptional()
  @IsString()
  selectedBranch?: string;

  @IsOptional()
  @IsObject()
  user?: {
    name?: string;
    login?: string;
    avatarUrl?: string;
  };
}

export class VerifyOrgGithubCommitDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  repoName!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  commitSha!: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  targetBranch?: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  githubToken?: string;
}
