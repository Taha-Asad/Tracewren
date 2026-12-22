import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsOptional, IsString, Length, Matches, MaxLength } from 'class-validator';

export class UpdateProgramDto {
  @IsOptional()
  @IsString()
  @Length(2, 120, { message: 'The program name has 2 to 120 characters.' })
  name?: string;

  @IsOptional()
  @IsIn(['PUBLIC', 'INVITE_ONLY'])
  visibility?: 'PUBLIC' | 'INVITE_ONLY';

  @IsOptional()
  @IsString()
  @Length(1, 10000, { message: 'The policy has 1 to 10,000 characters.' })
  policyMarkdown?: string;

  /** An empty text removes the address. */
  @IsOptional()
  @Matches(/^$|^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/, { message: 'Enter a valid contact email address.' })
  @MaxLength(254)
  contactEmail?: string;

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

  /** True stops new reports. Reports already open keep going. */
  @IsOptional()
  @IsBoolean()
  paused?: boolean;
}

export class ChangeRoleDto {
  @IsOptional()
  @IsIn(['LEAD_TRIAGER', 'TRIAGER', 'REVIEWER', 'REMEDIATOR'])
  programRole?: 'LEAD_TRIAGER' | 'TRIAGER' | 'REVIEWER' | 'REMEDIATOR';

  @IsOptional()
  @IsIn(['ORG_ADMIN', 'ORG_DEFENDER'])
  organizationRole?: 'ORG_ADMIN' | 'ORG_DEFENDER';
}
