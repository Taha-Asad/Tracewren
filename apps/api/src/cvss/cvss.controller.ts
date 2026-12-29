import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CvssService } from './cvss.service.js';
import { CalculateCvssDto } from './dto/calculate-cvss.dto.js';
import { Public } from '../auth/decorators/public.decorator.js';

@Controller('cvss')
@Throttle({ default: { limit: 60, ttl: 60_000 } })
export class CvssController {
  constructor(private readonly cvssService: CvssService) {}

  /**
   * Public Endpoint: Evaluates CVSS 3.1 vector string with deterministic sub-score telemetry.
   */
  @Public()
  @Post('calculate')
  @HttpCode(HttpStatus.OK)
  calculate(@Body() dto: CalculateCvssDto) {
    return this.cvssService.calculate(dto);
  }
}
