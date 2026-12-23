import { isRole, type Role } from '@orkivo/shared';
import { jwtVerify, SignJWT } from 'jose';
import { unauthorized } from '../common/app-error.js';

const ISSUER = 'orkivo';
const AUDIENCE = 'orkivo-api';

export interface AccessClaims {
  userId: string;
  role: Role;
}

/** Short-lived HS256 JWTs carrying the user id and role. */
export class AccessTokens {
  private readonly key: Uint8Array;

  constructor(
    secret: string,
    readonly ttlSec: number,
  ) {
    this.key = new TextEncoder().encode(secret);
  }

  sign({ userId, role }: AccessClaims): Promise<string> {
    return new SignJWT({ role })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(userId)
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(`${this.ttlSec}s`)
      .sign(this.key);
  }

  async verify(token: string): Promise<AccessClaims> {
    try {
      const { payload } = await jwtVerify(token, this.key, {
        issuer: ISSUER,
        audience: AUDIENCE,
        algorithms: ['HS256'],
      });
      if (!payload.sub || !isRole(payload.role)) throw new Error('bad claims');
      return { userId: payload.sub, role: payload.role };
    } catch {
      throw unauthorized('Access token is invalid or expired');
    }
  }
}
