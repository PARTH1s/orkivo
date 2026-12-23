import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { hasRole, type Role } from '@orkivo/shared';
import { AppError, unauthorized } from '../common/app-error.js';
import { AccessTokens } from './access-tokens.js';
import { IS_PUBLIC, MIN_ROLE, type AuthenticatedRequest } from './decorators.js';

/**
 * Runs for every route: a valid access token is required unless the route is
 * marked @Public(), and @MinRole() routes also check the role. Secure by
 * default, so a new endpoint cannot be left open by accident.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly accessTokens: AccessTokens,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const [scheme, token] = (request.headers.authorization ?? '').split(' ');
    if (scheme !== 'Bearer' || !token) throw unauthorized();
    request.auth = await this.accessTokens.verify(token);

    const minRole = this.reflector.getAllAndOverride<Role | undefined>(MIN_ROLE, targets);
    if (minRole && !hasRole(request.auth.role, minRole)) {
      throw new AppError(403, 'FORBIDDEN', `Needs the ${minRole} role`);
    }
    return true;
  }
}
