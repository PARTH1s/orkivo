import { hasRole, loginSchema, registerSchema, ROLES } from './auth.js';

describe('hasRole', () => {
  it.each([
    ['viewer', 'viewer', true],
    ['viewer', 'operator', false],
    ['operator', 'viewer', true],
    ['operator', 'admin', false],
    ['admin', 'operator', true],
    ['admin', 'admin', true],
  ] as const)('%s meets %s: %s', (role, required, expected) => {
    expect(hasRole(role, required)).toBe(expected);
  });

  it('lists roles from least to most powerful', () => {
    expect(ROLES).toEqual(['viewer', 'operator', 'admin']);
  });
});

describe('registerSchema', () => {
  it('normalises the email', () => {
    const input = registerSchema.parse({ email: '  Parth@Example.COM ', password: 'x'.repeat(12) });
    expect(input.email).toBe('parth@example.com');
  });

  it('drops fields it does not know, such as a role', () => {
    const input = registerSchema.parse({
      email: 'a@b.co',
      password: 'x'.repeat(12),
      role: 'admin',
    });
    expect(input).not.toHaveProperty('role');
  });

  it.each([
    ['a bad email', { email: 'nope', password: 'x'.repeat(12) }],
    ['a short password', { email: 'a@b.co', password: 'x'.repeat(11) }],
    ['a huge password', { email: 'a@b.co', password: 'x'.repeat(129) }],
  ])('rejects %s', (_case, body) => {
    expect(registerSchema.safeParse(body).success).toBe(false);
  });
});

describe('loginSchema', () => {
  it('accepts any non-empty password, so old passwords still log in', () => {
    expect(loginSchema.safeParse({ email: 'a@b.co', password: 'short' }).success).toBe(true);
  });
});
