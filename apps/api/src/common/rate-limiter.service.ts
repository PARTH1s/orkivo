import { Inject, Injectable, Logger } from '@nestjs/common';
import { APP_CONFIG, type AppConfig, type RateLimit } from '../config/config.js';
import { REDIS, type Redis } from '../redis/redis.module.js';
import { AppError } from './app-error.js';

/**
 * Fixed-window counter in Redis, so every API instance shares one count.
 * If Redis is down the request is allowed: a short outage should not lock
 * everybody out of logging in.
 */
@Injectable()
export class RateLimiter {
  private readonly logger = new Logger(RateLimiter.name);

  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async hit(key: string, { limit, windowSec }: RateLimit): Promise<void> {
    const redisKey = `${this.config.redisKeyPrefix}ratelimit:${key}`;
    let count: number;
    let ttl: number;
    try {
      const replies = await this.redis
        .multi()
        .incr(redisKey)
        .expire(redisKey, windowSec, 'NX')
        .ttl(redisKey)
        .exec();
      count = Number(replies[0]);
      ttl = Number(replies[2]);
    } catch (error) {
      this.logger.warn(`Rate limit skipped, Redis unavailable: ${(error as Error).message}`);
      return;
    }
    if (count > limit) {
      const error = new AppError(429, 'RATE_LIMITED', 'Too many attempts, try again later');
      throw Object.assign(error, { retryAfterSec: Math.max(ttl, 1) });
    }
  }
}
