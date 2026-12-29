import { Controller, Headers, HttpCode, HttpStatus, Post, Req } from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request } from 'express';
import { loadCronSecret, verifyCronRequest } from './cron-auth.js';
import { LifecycleCronService } from './lifecycle-cron.service.js';

/**
 * POST /api/cron/lifecycle-evaluate (SRS FR-5.4 / Section 2.6). Called hourly by the
 * lifecycle-cron GitHub Actions workflow. No session or tenant guard: the HMAC contract is the
 * only accepted credential, verified before any database work, and the route acts on no
 * caller-chosen tenant.
 */
// SkipThrottle: the throttler's storage is PostgreSQL, and Section 2.6 requires the HMAC check to run
// before any database work. A bad signature costs one HMAC and is rejected without touching the DB.
@SkipThrottle()
@Controller('cron')
export class LifecycleCronController {
  constructor(private readonly lifecycle: LifecycleCronService) {}

  @Post('lifecycle-evaluate')
  @HttpCode(HttpStatus.OK)
  async evaluate(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-cron-timestamp') timestamp: string | undefined,
    @Headers('x-cron-signature') signature: string | undefined,
  ) {
    verifyCronRequest({
      secret: loadCronSecret(),
      timestampHeader: timestamp,
      signatureHeader: signature,
      rawBody: req.rawBody ?? Buffer.alloc(0),
    });
    return this.lifecycle.run();
  }
}
