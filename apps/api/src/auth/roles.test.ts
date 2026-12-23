import { Controller, Get } from '@nestjs/common';
import type { AuthResponse, AuthUser, Role } from '@orkivo/shared';
import request from 'supertest';
import { createTestApp, type TestApp } from '../testing/test-app.js';
import { MinRole } from './decorators.js';

@Controller('test-roles')
class RolesTestController {
  @Get('viewer')
  @MinRole('viewer')
  viewer() {
    return 'ok';
  }

  @Get('operator')
  @MinRole('operator')
  operator() {
    return 'ok';
  }

  @Get('admin')
  @MinRole('admin')
  admin() {
    return 'ok';
  }

  @Get('any')
  any() {
    return 'ok';
  }
}

let t: TestApp;
const tokens = {} as Record<Role, string>;
const users = {} as Record<Role, AuthUser>;

beforeAll(async () => {
  t = await createTestApp({ controllers: [RolesTestController] });
  for (const role of ['viewer', 'operator', 'admin'] as const) {
    const email = `${role}@example.com`;
    await request(t.server)
      .post('/api/auth/register')
      .send({ email, password: 'long enough pass' })
      .expect(201);
    await t.db.pool.query('UPDATE users SET role = $2 WHERE email = $1', [email, role]);
    const response = await request(t.server)
      .post('/api/auth/login')
      .send({ email, password: 'long enough pass' })
      .expect(200);
    const body = response.body as AuthResponse;
    tokens[role] = body.accessToken;
    users[role] = body.user;
  }
});

afterAll(async () => {
  await t.close();
});

const get = (path: string, role: Role) =>
  request(t.server).get(path).set('Authorization', `Bearer ${tokens[role]}`);

describe('role checks', () => {
  it.each([
    ['viewer', 'viewer', 200],
    ['viewer', 'operator', 403],
    ['viewer', 'admin', 403],
    ['operator', 'viewer', 200],
    ['operator', 'operator', 200],
    ['operator', 'admin', 403],
    ['admin', 'viewer', 200],
    ['admin', 'operator', 200],
    ['admin', 'admin', 200],
  ] as const)('%s calling a %s endpoint gets %i', async (role, endpoint, status) => {
    await get(`/api/test-roles/${endpoint}`, role).expect(status);
  });

  it('requires a login even on endpoints without a role', async () => {
    await request(t.server).get('/api/test-roles/any').expect(401);
    await get('/api/test-roles/any', 'viewer').expect(200);
  });
});

describe('user management', () => {
  it('lets only admins list users', async () => {
    await get('/api/users', 'operator').expect(403);
    const response = await get('/api/users', 'admin').expect(200);
    expect(response.body).toEqual(expect.arrayContaining(Object.values(users)));
  });

  const setRole = (id: string, role: string, as: Role = 'admin') =>
    request(t.server)
      .patch(`/api/users/${id}/role`)
      .set('Authorization', `Bearer ${tokens[as]}`)
      .send({ role });

  it('lets an admin change a role', async () => {
    const response = await setRole(users.viewer.id, 'operator').expect(200);
    expect(response.body).toEqual({ ...users.viewer, role: 'operator' });
    await setRole(users.viewer.id, 'viewer').expect(200);
  });

  it('does not let an operator change roles', async () => {
    await setRole(users.viewer.id, 'admin', 'operator').expect(403);
  });

  it('does not let an admin change their own role', async () => {
    await setRole(users.admin.id, 'viewer').expect(409);
  });

  it('rejects unknown roles, bad ids and missing users', async () => {
    await setRole(users.viewer.id, 'superuser').expect(400);
    await setRole('not-a-uuid', 'viewer').expect(400);
    await setRole('00000000-0000-4000-8000-000000000000', 'viewer').expect(404);
  });
});
