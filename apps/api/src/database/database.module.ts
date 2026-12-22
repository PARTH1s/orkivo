import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { createPool, type Pool } from '@orkivo/db';
import { APP_CONFIG, type AppConfig } from '../config/config.js';

export const PG_POOL = Symbol('PG_POOL');

@Global()
@Module({
  providers: [
    {
      provide: PG_POOL,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) =>
        createPool({ connectionString: config.databaseUrl, applicationName: 'orkivo-api' }),
    },
  ],
  exports: [PG_POOL],
})
export class DatabaseModule implements OnApplicationShutdown {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }
}
