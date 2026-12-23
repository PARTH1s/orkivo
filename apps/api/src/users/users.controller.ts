import { Body, Controller, Get, Inject, Param, ParseUUIDPipe, Patch } from '@nestjs/common';
import type { Pool } from '@orkivo/db';
import { updateRoleSchema, type AuthUser, type UpdateRoleInput } from '@orkivo/shared';
import type { AccessClaims } from '../auth/access-tokens.js';
import { CurrentUser, MinRole } from '../auth/decorators.js';
import { AppError } from '../common/app-error.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { PG_POOL } from '../database/database.module.js';
import { listUsers, updateUserRole } from './users.repository.js';

@MinRole('admin')
@Controller('users')
export class UsersController {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  @Get()
  list(): Promise<AuthUser[]> {
    return listUsers(this.pool);
  }

  /**
   * The new role shows up in the user's next access token (at most 15 minutes,
   * when the browser refreshes), because refresh reads the role from the database.
   */
  @Patch(':id/role')
  async updateRole(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(updateRoleSchema)) { role }: UpdateRoleInput,
    @CurrentUser() caller: AccessClaims,
  ): Promise<AuthUser> {
    // Stops the last admin from locking everyone out by demoting themselves.
    if (id === caller.userId) {
      throw new AppError(409, 'CONFLICT', 'You cannot change your own role');
    }
    const user = await updateUserRole(this.pool, id, role);
    if (!user) throw new AppError(404, 'NOT_FOUND', 'User not found');
    return user;
  }
}
