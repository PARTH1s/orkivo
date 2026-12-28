import { z } from 'zod';

export const JOB_STATUSES = ['queued', 'running', 'succeeded', 'dead', 'cancelled'] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

/** Redis channel (after the key prefix) told about jobs that can run now. */
export const JOB_AVAILABLE_CHANNEL = 'jobs:available';

export interface JobAvailableMessage {
  queue: string;
}

export const MAX_PAYLOAD_BYTES = 64 * 1024;

const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;

/**
 * Every job type the workers know, with the payload it takes. A job of any
 * other type is refused at creation, so a typo cannot sit in the queue forever.
 */
export const JOB_PAYLOAD_SCHEMAS = {
  /** Waits, then succeeds. For demos and load tests. */
  'demo.sleep': z.object({ ms: z.int().min(0).max(600_000) }),
  /** Fails its first `failTimes` attempts, then succeeds. For retry demos. */
  'demo.flaky': z.object({
    failTimes: z.int().min(0).max(25),
    ms: z.int().min(0).max(60_000).default(0),
  }),
  /** Calls an HTTP(S) URL. The worker blocks private addresses (phase 6). */
  'http.request': z.object({
    url: z.url({ protocol: /^https?$/ }).max(2048),
    method: z.enum(HTTP_METHODS).default('GET'),
    headers: z.record(z.string().max(256), z.string().max(4096)).default({}),
    body: z.string().max(MAX_PAYLOAD_BYTES).optional(),
  }),
} as const;

export type JobType = keyof typeof JOB_PAYLOAD_SCHEMAS;
export const JOB_TYPES = Object.keys(JOB_PAYLOAD_SCHEMAS) as JobType[];
export type JobPayload<T extends JobType> = z.output<(typeof JOB_PAYLOAD_SCHEMAS)[T]>;

export const QUEUE_NAME = /^[a-z0-9][a-z0-9_-]{0,62}$/;
const MAX_DELAY_MS = 365 * 24 * 60 * 60 * 1000;

const commonFields = {
  queue: z.string().regex(QUEUE_NAME, 'Invalid queue name').default('default'),
  priority: z.int().min(-100).max(100).default(0),
  runAt: z.iso
    .datetime({ offset: true })
    .refine((value) => Date.parse(value) - Date.now() <= MAX_DELAY_MS, 'At most a year ahead')
    .optional(),
  maxAttempts: z.int().min(1).max(25).default(3),
  timeoutMs: z.int().min(1000).max(3_600_000).default(60_000),
};

function jobVariant<T extends JobType>(type: T) {
  return z.object({
    type: z.literal(type),
    payload: JOB_PAYLOAD_SCHEMAS[type],
    ...commonFields,
  });
}

export const createJobSchema = z
  .discriminatedUnion(
    'type',
    [jobVariant('demo.sleep'), jobVariant('demo.flaky'), jobVariant('http.request')],
    { error: () => `type must be one of: ${JOB_TYPES.join(', ')}` },
  )
  .refine(
    (job) => new TextEncoder().encode(JSON.stringify(job.payload)).length <= MAX_PAYLOAD_BYTES,
    { message: `Payload must be at most ${MAX_PAYLOAD_BYTES / 1024} KB`, path: ['payload'] },
  );

export type CreateJobInput = z.output<typeof createJobSchema>;

export interface Job {
  id: string;
  queue: string;
  type: string;
  payload: unknown;
  status: JobStatus;
  priority: number;
  runAt: string;
  attempt: number;
  maxAttempts: number;
  timeoutMs: number;
  result: unknown;
  lastError: string | null;
  createdBy: string | null;
  cancelRequestedAt: string | null;
  createdAt: string;
  updatedAt: string;
  finishedAt: string | null;
}

export const listJobsQuerySchema = z.object({
  status: z
    .string()
    .transform((value) => value.split(','))
    .pipe(z.array(z.enum(JOB_STATUSES)))
    .optional(),
  queue: z.string().regex(QUEUE_NAME).optional(),
  type: z.string().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().max(200).optional(),
});

export type ListJobsQuery = z.output<typeof listJobsQuerySchema>;

export interface Page<T> {
  items: T[];
  /** Pass as `cursor` to get the next page; null on the last page. */
  nextCursor: string | null;
}

/** Idempotency-Key: 1 to 255 visible ASCII characters. */
export const IDEMPOTENCY_KEY = /^[\x21-\x7e]{1,255}$/;
