import { ArgumentsHost, Catch, ExceptionFilter } from '@nestjs/common';
import type { Response } from 'express';
import { GithubOutageException } from './github-errors.js';

/** FR-6.4: passes on how long to wait before asking GitHub again. */
@Catch(GithubOutageException)
export class GithubOutageFilter implements ExceptionFilter {
  catch(error: GithubOutageException, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    response.setHeader('Retry-After', String(error.retryAfterSeconds));
    response.status(error.getStatus()).json(error.getResponse());
  }
}
