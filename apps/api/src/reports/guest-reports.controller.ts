import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../auth/decorators/public.decorator.js';
import { GuestReportsService } from './guest-reports.service.js';
import { GuestMutateReportDto, GuestRotateTokenDto } from './dto/guest-mutation.dto.js';

@Controller('v1/reports')
export class GuestReportsController {
  constructor(private readonly guestReportsService: GuestReportsService) {}

  private extractGuestToken(xGuestToken?: string, authHeader?: string): string | undefined {
    if (xGuestToken?.trim()) return xGuestToken.trim();
    if (authHeader?.startsWith('Bearer ')) return authHeader.slice(7).trim();
    return undefined;
  }

  /** Guest Class A + Class B report read (FR-1.2b, Class C stripped). */
  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get(':id/guest')
  async getGuestReport(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Headers('x-guest-token') xGuestToken?: string,
    @Headers('authorization') authHeader?: string,
  ) {
    return this.guestReportsService.getGuestReport(id, this.extractGuestToken(xGuestToken, authHeader));
  }

  /** Guest JCS-signed mutation (POST_COMMENT, WITHDRAW_REPORT, VERIFIED_RESEARCHER, RETEST_FAILED, FR-1.6f). */
  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post(':id/guest/mutate')
  @HttpCode(HttpStatus.OK)
  async mutateGuestReport(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: GuestMutateReportDto,
    @Headers('x-guest-token') xGuestToken?: string,
    @Headers('authorization') authHeader?: string,
    @Headers('x-guest-signature') xGuestSignature?: string,
  ) {
    return this.guestReportsService.mutateGuestReport(
      id,
      this.extractGuestToken(xGuestToken, authHeader),
      xGuestSignature,
      dto,
    );
  }

  /** Signature-only guest bearer token rotation (FR-1.6e — zero bearer token required). */
  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post(':id/guest-token/rotate')
  @HttpCode(HttpStatus.OK)
  async rotateGuestToken(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: GuestRotateTokenDto,
    @Headers('x-guest-signature') xGuestSignature?: string,
  ) {
    return this.guestReportsService.rotateGuestToken(id, xGuestSignature, dto);
  }
}
