import {
  Catch,
  HttpException,
  HttpStatus,
  Logger,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import type { ApiErrorBody, ErrorCode } from '@orkivo/shared';
import type { Response } from 'express';
import { AppError } from './app-error.js';

const CODE_BY_STATUS: Record<number, ErrorCode> = {
  400: 'VALIDATION_FAILED',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  413: 'VALIDATION_FAILED',
  429: 'RATE_LIMITED',
  422: 'VALIDATION_FAILED',
};

/** Turns every error into `{ error: { code, message, details? } }`. */
@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(ErrorFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const [status, body] = this.toBody(exception);
    response.status(status).json(body);
  }

  private toBody(exception: unknown): [number, ApiErrorBody] {
    if (exception instanceof AppError) {
      const { code, message, details } = exception;
      return [exception.status, { error: { code, message, ...(details && { details }) } }];
    }
    // Nest's own errors (unknown route, bad UUID...) and body parser errors carry a status.
    const status = exception instanceof HttpException ? exception.getStatus() : statusOf(exception);
    const code = status ? CODE_BY_STATUS[status] : undefined;
    if (status && code) {
      const message = exception instanceof Error ? exception.message : 'Request failed';
      return [status, { error: { code, message } }];
    }
    this.logger.error(exception);
    return [
      HttpStatus.INTERNAL_SERVER_ERROR,
      { error: { code: 'INTERNAL', message: 'Something went wrong' } },
    ];
  }
}

function statusOf(error: unknown): number | undefined {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === 'number' && status >= 400 && status < 500 ? status : undefined;
}
