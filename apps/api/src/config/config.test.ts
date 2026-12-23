import { loadConfig } from './config.js';

const valid = {
  DATABASE_URL: 'postgres://db',
  REDIS_URL: 'redis://r',
  API_PORT: '4000',
  JWT_SECRET: 's'.repeat(32),
};

describe('loadConfig', () => {
  it('reads the environment', () => {
    const config = loadConfig(valid);
    expect(config).toMatchObject({
      port: 4000,
      databaseUrl: 'postgres://db',
      redisUrl: 'redis://r',
      auth: { jwtSecret: 's'.repeat(32), cookieSecure: false },
    });
  });

  it('defaults the port to 3000', () => {
    expect(loadConfig({ ...valid, API_PORT: undefined }).port).toBe(3000);
  });

  it('uses secure cookies in production unless told otherwise', () => {
    expect(loadConfig({ ...valid, NODE_ENV: 'production' }).auth.cookieSecure).toBe(true);
    expect(
      loadConfig({ ...valid, NODE_ENV: 'production', COOKIE_SECURE: 'false' }).auth.cookieSecure,
    ).toBe(false);
  });

  it.each([
    ['a bad port', { ...valid, API_PORT: 'abc' }, 'API_PORT'],
    ['no database url', { ...valid, DATABASE_URL: undefined }, 'DATABASE_URL'],
    ['no redis url', { ...valid, REDIS_URL: undefined }, 'REDIS_URL'],
    ['no jwt secret', { ...valid, JWT_SECRET: undefined }, 'JWT_SECRET'],
    ['a short jwt secret', { ...valid, JWT_SECRET: 'short' }, 'JWT_SECRET'],
  ])('rejects %s', (_case, env, message) => {
    expect(() => loadConfig(env)).toThrow(message);
  });
});
