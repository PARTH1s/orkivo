import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { RateLimiter } from '../common/rate-limiter.service.js';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { AccessTokens } from './access-tokens.js';
import { AuthController } from './auth.controller.js';
import { AuthGuard } from './auth.guard.js';
import { AuthService } from './auth.service.js';
import { PasswordHasher } from './password.service.js';

@Module({
  controllers: [AuthController],
  providers: [
    AuthService,
    RateLimiter,
    {
      provide: AccessTokens,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) =>
        new AccessTokens(config.auth.jwtSecret, config.auth.accessTokenTtlSec),
    },
    {
      provide: PasswordHasher,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => new PasswordHasher(config.auth.passwordHashing),
    },
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
  exports: [AccessTokens, PasswordHasher],
})
export class AuthModule {}
