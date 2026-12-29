import { BadRequestException, Injectable } from '@nestjs/common';
import { calculateCvss31, CvssCalculationResult } from './cvss.engine.js';
import { CalculateCvssDto } from './dto/calculate-cvss.dto.js';

@Injectable()
export class CvssService {
  /**
   * Computes deterministic CVSS 3.1 score, severity, exploitability, impact, and bounty range.
   */
  calculate(dto: CalculateCvssDto): CvssCalculationResult {
    try {
      const policy = dto.policy
        ? {
            min: dto.policy.min ?? 100,
            max: dto.policy.max ?? 10000,
            currency: dto.policy.currency || 'USD',
          }
        : undefined;

      return calculateCvss31(dto.vector, policy);
    } catch (err: any) {
      throw new BadRequestException(err.message || 'Invalid CVSS 3.1 vector specification');
    }
  }
}
