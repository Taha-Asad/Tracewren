import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export class DispatchOutboxDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

/** BR-5.3: null removes the webhook. The format is checked in the service against Slack's webhook host. */
export class SaveSlackWebhookDto {
  @IsOptional()
  @IsString()
  @MaxLength(256)
  webhookUrl?: string | null;
}
