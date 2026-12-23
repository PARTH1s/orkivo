import { createParamDecorator, SetMetadata, type ExecutionContext } from '@nestjs/common';
import type { Role } from '@orkivo/shared';
import type { Request } from 'express';
import type { AccessClaims } from './access-tokens.js';

export const IS_PUBLIC = 'orkivo:isPublic';
export const MIN_ROLE = 'orkivo:minRole';

/** The endpoint can be called without an access token. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** The caller needs at least this role (admin > operator > viewer). */
export const MinRole = (role: Role) => SetMetadata(MIN_ROLE, role);

export type AuthenticatedRequest = Request & { auth?: AccessClaims };

/** The claims of the caller's access token. */
export const CurrentUser = createParamDecorator((_data: unknown, context: ExecutionContext) => {
  return context.switchToHttp().getRequest<AuthenticatedRequest>().auth;
});
