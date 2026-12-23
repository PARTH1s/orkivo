import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { withTransaction, type Pool, type Queryable } from '@orkivo/db';
import type { AuthResponse, AuthUser, LoginInput, RegisterInput } from '@orkivo/shared';
import { AppError, unauthorized } from '../common/app-error.js';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { PG_POOL } from '../database/database.module.js';
import { findUserByEmail, findUserById, insertUser } from '../users/users.repository.js';
import { AccessTokens } from './access-tokens.js';
import { PasswordHasher } from './password.service.js';
import {
  insertRefreshToken,
  lockRefreshToken,
  markRefreshTokenUsed,
  revokeFamily,
  revokeFamilyOfToken,
} from './refresh-tokens.repository.js';

export interface Session {
  auth: AuthResponse;
  /** The new refresh token, or undefined when the current cookie should be kept. */
  refreshToken?: string;
}

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
const newToken = () => randomBytes(32).toString('base64url');

@Injectable()
export class AuthService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly passwords: PasswordHasher,
    private readonly accessTokens: AccessTokens,
  ) {}

  async register(input: RegisterInput): Promise<Session> {
    const passwordHash = await this.passwords.hash(input.password);
    // Self-registered users always start as viewers; only an admin can raise a role.
    const user = await insertUser(this.pool, { email: input.email, passwordHash, role: 'viewer' });
    if (!user) throw new AppError(409, 'CONFLICT', 'An account with this email already exists');
    return this.startSession(user);
  }

  async login(input: LoginInput): Promise<Session> {
    const user = await findUserByEmail(this.pool, input.email);
    const ok = user
      ? await this.passwords.verify(user.passwordHash, input.password)
      : await this.passwords.verifyDummy(input.password);
    if (!user || !ok) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect');
    }
    return this.startSession({ id: user.id, email: user.email, role: user.role });
  }

  /**
   * Swaps a refresh token for a new one (rotation). A token that was already
   * used means it was probably stolen: the whole family is revoked. The one
   * exception is a reuse within a few seconds, which is two tabs refreshing
   * at the same time; that request gets an access token and keeps the cookie
   * the other request set.
   */
  async refresh(refreshToken: string): Promise<Session> {
    const { refreshReuseGraceSec, refreshTokenTtlSec } = this.config.auth;
    const outcome = await withTransaction(this.pool, async (client) => {
      const token = await lockRefreshToken(client, hashToken(refreshToken), refreshReuseGraceSec);
      if (!token || token.revoked || token.expired) return { kind: 'invalid' } as const;
      const user: AuthUser = { id: token.userId, email: token.email, role: token.role };
      if (token.used) {
        if (token.usedWithinGrace) return { kind: 'grace', user } as const;
        await revokeFamily(client, token.familyId);
        return { kind: 'reused' } as const;
      }
      const next = newToken();
      const nextId = await insertRefreshToken(client, {
        userId: token.userId,
        familyId: token.familyId,
        tokenHash: hashToken(next),
        ttlSec: refreshTokenTtlSec,
      });
      await markRefreshTokenUsed(client, token.id, nextId);
      return { kind: 'rotated', user, refreshToken: next } as const;
    });

    switch (outcome.kind) {
      case 'invalid':
        throw unauthorized('Session expired, log in again');
      case 'reused':
        throw unauthorized('Session was revoked, log in again');
      case 'grace':
        return { auth: await this.authResponse(outcome.user) };
      case 'rotated':
        return { auth: await this.authResponse(outcome.user), refreshToken: outcome.refreshToken };
    }
  }

  async logout(refreshToken: string): Promise<void> {
    await revokeFamilyOfToken(this.pool, hashToken(refreshToken));
  }

  async me(userId: string): Promise<AuthUser> {
    const user = await findUserById(this.pool, userId);
    if (!user) throw unauthorized('Account no longer exists');
    return user;
  }

  private async startSession(user: AuthUser, db: Queryable = this.pool): Promise<Session> {
    const refreshToken = newToken();
    await insertRefreshToken(db, {
      userId: user.id,
      familyId: randomUUID(),
      tokenHash: hashToken(refreshToken),
      ttlSec: this.config.auth.refreshTokenTtlSec,
    });
    return { auth: await this.authResponse(user), refreshToken };
  }

  private async authResponse(user: AuthUser): Promise<AuthResponse> {
    return {
      accessToken: await this.accessTokens.sign({ userId: user.id, role: user.role }),
      expiresIn: this.accessTokens.ttlSec,
      user,
    };
  }
}
