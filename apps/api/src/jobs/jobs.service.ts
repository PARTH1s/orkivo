import { Inject, Injectable, Logger } from '@nestjs/common';
import { withTransaction, type Pool, type PoolClient } from '@orkivo/db';
import {
  JOB_AVAILABLE_CHANNEL,
  type CreateJobInput,
  type Job,
  type JobAvailableMessage,
  type ListJobsQuery,
  type Page,
} from '@orkivo/shared';
import { AppError } from '../common/app-error.js';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { PG_POOL } from '../database/database.module.js';
import { REDIS, type Redis } from '../redis/redis.module.js';
import { decodeCursor, encodeCursor } from './cursor.js';
import { attachJob, claimIdempotencyKey, findIdempotencyKey } from './idempotency.repository.js';
import { findJob, findQueueId, insertJob, listJobs } from './jobs.repository.js';
import { requestHash } from './request-hash.js';

export interface CreateResult {
  job: Job;
  /** True when an earlier request with the same Idempotency-Key made this job. */
  replayed: boolean;
}

@Injectable()
export class JobsService {
  private readonly logger = new Logger(JobsService.name);

  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async create(
    input: CreateJobInput,
    userId: string,
    idempotencyKey?: string,
  ): Promise<CreateResult> {
    const outcome = await withTransaction(this.pool, async (client) => {
      if (idempotencyKey) {
        const hash = requestHash(input);
        const owned = await claimIdempotencyKey(client, {
          userId,
          key: idempotencyKey,
          requestHash: hash,
        });
        if (!owned) {
          const existing = await findIdempotencyKey(client, userId, idempotencyKey);
          if (!existing || existing.requestHash !== hash) {
            throw new AppError(
              422,
              'IDEMPOTENCY_KEY_REUSED',
              'This Idempotency-Key was already used for a different request',
            );
          }
          return { jobId: existing.jobId, replayed: true, runsNow: false, queue: input.queue };
        }
      }
      const { id, runsNow } = await this.insert(client, input, userId);
      if (idempotencyKey) await attachJob(client, { userId, key: idempotencyKey, jobId: id });
      return { jobId: id, replayed: false, runsNow, queue: input.queue };
    });

    // After the commit, so a worker that wakes up can already see the job.
    if (outcome.runsNow) this.announce(outcome.queue);
    const job = await findJob(this.pool, outcome.jobId);
    return { job: job!, replayed: outcome.replayed };
  }

  async get(id: string): Promise<Job> {
    const job = await findJob(this.pool, id);
    if (!job) throw new AppError(404, 'NOT_FOUND', 'Job not found');
    return job;
  }

  async list(query: ListJobsQuery): Promise<Page<Job>> {
    const { jobs, last } = await listJobs(this.pool, {
      statuses: query.status,
      queue: query.queue,
      type: query.type,
      after: query.cursor ? decodeCursor(query.cursor) : undefined,
      limit: query.limit,
    });
    return { items: jobs, nextCursor: last && encodeCursor(last) };
  }

  private async insert(client: PoolClient, input: CreateJobInput, userId: string) {
    const queue = await findQueueId(client, input.queue);
    if (!queue) {
      throw new AppError(400, 'VALIDATION_FAILED', 'Request is invalid', [
        { path: 'queue', message: `Queue "${input.queue}" does not exist` },
      ]);
    }
    return insertJob(client, {
      queueId: queue.id,
      type: input.type,
      payload: input.payload,
      priority: input.priority,
      runAt: input.runAt,
      maxAttempts: input.maxAttempts,
      timeoutMs: input.timeoutMs,
      createdBy: userId,
    });
  }

  /** Wakes idle workers. If this is lost (Redis down), workers find the job by polling. */
  private announce(queue: string): void {
    const message: JobAvailableMessage = { queue };
    this.redis
      .publish(`${this.config.redisKeyPrefix}${JOB_AVAILABLE_CHANNEL}`, JSON.stringify(message))
      .catch((error: Error) => this.logger.warn(`job.available not sent: ${error.message}`));
  }
}
