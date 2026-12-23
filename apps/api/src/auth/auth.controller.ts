import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import {
  loginSchema,
  registerSchema,
  type AuthResponse,
  type AuthUser,
  type LoginInput,
  type RegisterInput,
} from '@orkivo/shared';
import type { CookieOptions, Request, Response } from 'express';
import { AppError, unauthorized } from '../common/app-error.js';
import { RateLimiter } from '../common/rate-limiter.service.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import type { AccessClaims } from './access-tokens.js';
import { AuthService, type Session } from './auth.service.js';
import { CurrentUser, Public } from './decorators.js';

export const REFRESH_COOKIE = 'orkivo_refresh';
/** The browser only sends the refresh cookie to the auth endpoints. */
const COOKIE_PATH = '/api/auth';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly rateLimiter: RateLimiter,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Public()
  @Post('register')
  async register(
    @Body(new ZodPipe(registerSchema)) input: RegisterInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    await this.limit(res, `register:ip:${req.ip}`, this.config.rateLimits.registerPerIp);
    return this.send(res, await this.auth.register(input));
  }

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(
    @Body(new ZodPipe(loginSchema)) input: LoginInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    const { loginPerIp, loginPerEmail } = this.config.rateLimits;
    await this.limit(res, `login:ip:${req.ip}`, loginPerIp);
    await this.limit(res, `login:email:${input.email}`, loginPerEmail);
    return this.send(res, await this.auth.login(input));
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    const token = readRefreshCookie(req);
    if (!token) throw unauthorized('No session, log in again');
    try {
      return this.send(res, await this.auth.refresh(token));
    } catch (error) {
      res.clearCookie(REFRESH_COOKIE, this.cookieOptions());
      throw error;
    }
  }

  /** Public, because the access token may already have expired when the user logs out. */
  @Public()
  @Post('logout')
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    const token = readRefreshCookie(req);
    if (token) await this.auth.logout(token);
    res.clearCookie(REFRESH_COOKIE, this.cookieOptions());
  }

  @Get('me')
  me(@CurrentUser() claims: AccessClaims): Promise<AuthUser> {
    return this.auth.me(claims.userId);
  }

  private send(res: Response, session: Session): AuthResponse {
    if (session.refreshToken) {
      res.cookie(REFRESH_COOKIE, session.refreshToken, {
        ...this.cookieOptions(),
        maxAge: this.config.auth.refreshTokenTtlSec * 1000,
      });
    }
    return session.auth;
  }

  private cookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      secure: this.config.auth.cookieSecure,
      sameSite: 'strict',
      path: COOKIE_PATH,
    };
  }

  private async limit(
    res: Response,
    key: string,
    rule: AppConfig['rateLimits']['loginPerIp'],
  ): Promise<void> {
    try {
      await this.rateLimiter.hit(key, rule);
    } catch (error) {
      const retryAfter = (error as { retryAfterSec?: number }).retryAfterSec;
      if (error instanceof AppError && retryAfter) res.setHeader('Retry-After', String(retryAfter));
      throw error;
    }
  }
}

function readRefreshCookie(req: Request): string | undefined {
  const cookies = req.cookies as Record<string, string | undefined> | undefined;
  return cookies?.[REFRESH_COOKIE] || undefined;
}
