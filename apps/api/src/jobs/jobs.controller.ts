import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import {
  createJobSchema,
  IDEMPOTENCY_KEY,
  listJobsQuerySchema,
  type CreateJobInput,
  type Job,
  type ListJobsQuery,
  type Page,
} from '@orkivo/shared';
import type { Response } from 'express';
import type { AccessClaims } from '../auth/access-tokens.js';
import { CurrentUser, MinRole } from '../auth/decorators.js';
import { AppError } from '../common/app-error.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { JobsService } from './jobs.service.js';

@Controller('jobs')
export class JobsController {
  constructor(private readonly jobs: JobsService) {}

  /**
   * Creates a job. With an Idempotency-Key header, repeating the request
   * (e.g. after a timeout) returns the same job instead of making another.
   */
  @Post()
  @MinRole('operator')
  async create(
    @Body(new ZodPipe(createJobSchema)) input: CreateJobInput,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @CurrentUser() caller: AccessClaims,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Job> {
    if (idempotencyKey !== undefined && !IDEMPOTENCY_KEY.test(idempotencyKey)) {
      throw new AppError(400, 'VALIDATION_FAILED', 'Request is invalid', [
        { path: 'Idempotency-Key', message: 'Must be 1 to 255 visible ASCII characters' },
      ]);
    }
    const { job, replayed } = await this.jobs.create(input, caller.userId, idempotencyKey);
    if (replayed) res.setHeader('Idempotency-Replayed', 'true');
    return job;
  }

  @Get()
  list(@Query(new ZodPipe(listJobsQuerySchema)) query: ListJobsQuery): Promise<Page<Job>> {
    return this.jobs.list(query);
  }

  @Get(':id')
  get(@Param('id', new ParseUUIDPipe()) id: string): Promise<Job> {
    return this.jobs.get(id);
  }
}
