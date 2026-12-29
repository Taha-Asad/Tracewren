import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Response } from 'express';
import { DATABASE_FULL, isDatabaseFull, QUOTA_ERROR_MESSAGE, QUOTA_ERROR_STATUS, quotaCodeFromError } from './quota-errors.js';

@Catch(Prisma.PrismaClientKnownRequestError, Prisma.PrismaClientUnknownRequestError, Prisma.PrismaClientInitializationError)
export class PrismaExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(PrismaExceptionFilter.name);

  catch(
    exception:
      | Prisma.PrismaClientKnownRequestError
      | Prisma.PrismaClientUnknownRequestError
      | Prisma.PrismaClientInitializationError,
    host: ArgumentsHost,
  ) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();

    // FR-8.4: logical quota rejections raised by trg_enforce_tenant_db_quota (SQLSTATE P0001).
    const quotaCode = quotaCodeFromError(exception);
    if (quotaCode) {
      const status = QUOTA_ERROR_STATUS[quotaCode];
      return response.status(status).json({
        statusCode: status,
        error: quotaCode,
        error_code: quotaCode,
        message: QUOTA_ERROR_MESSAGE[quotaCode],
      });
    }

    if (isDatabaseFull(exception)) {
      this.logger.error(`PHYSICAL_DB_STORAGE_CRITICAL: PostgreSQL is out of disk space (53100). ${exception.message}`);
      return response.status(DATABASE_FULL.statusCode).json(DATABASE_FULL);
    }

    this.logger.error(`Prisma database exception [${(exception as any).code || 'INIT'}]: ${exception.message}`);

    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2002') {
        const target = (exception.meta?.target as string[]) || [];
        return response.status(HttpStatus.CONFLICT).json({
          statusCode: HttpStatus.CONFLICT,
          error: 'Conflict',
          message: `A record with this ${target.join(', ') || 'field'} already exists.`,
        });
      }

      if (exception.code === 'P1001' || exception.code === 'P1002' || exception.code === 'P1003') {
        return response.status(HttpStatus.SERVICE_UNAVAILABLE).json({
          statusCode: HttpStatus.SERVICE_UNAVAILABLE,
          error: 'Database Unavailable',
          message: 'Database server is currently waking up from idle suspend. Please retry in a moment.',
        });
      }
    }

    if (exception instanceof Prisma.PrismaClientInitializationError) {
      return response.status(HttpStatus.SERVICE_UNAVAILABLE).json({
        statusCode: HttpStatus.SERVICE_UNAVAILABLE,
        error: 'Database Unavailable',
        message: 'Database server is initializing. Please retry in a moment.',
      });
    }

    return response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      error: 'Internal Server Error',
      message: 'A database error occurred during operation execution.',
    });
  }
}
