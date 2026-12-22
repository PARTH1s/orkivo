import { Global, Inject, Logger, Module, type OnApplicationShutdown } from '@nestjs/common';
import { createClient, type RedisClientType } from 'redis';
import { APP_CONFIG, type AppConfig } from '../config/config.js';

export const REDIS = Symbol('REDIS');
export type Redis = RedisClientType;

const logger = new Logger('Redis');

@Global()
@Module({
  providers: [
    {
      provide: REDIS,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig): Redis => {
        const client: Redis = createClient({
          url: config.redisUrl,
          // Fail commands at once while disconnected instead of queueing them,
          // so the API keeps answering (and reports "down") when Redis is gone.
          disableOfflineQueue: true,
          socket: { connectTimeout: 2_000 },
        });
        client.on('error', (error: Error) => logger.warn(error.message));
        // Connect in the background: Redis being down must not stop the API from starting.
        client.connect().catch((error: Error) => logger.warn(error.message));
        return client;
      },
    },
  ],
  exports: [REDIS],
})
export class RedisModule implements OnApplicationShutdown {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  onApplicationShutdown(): void {
    if (this.redis.isOpen) this.redis.destroy();
  }
}
