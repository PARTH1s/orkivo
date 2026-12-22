import { loadConfig } from './config.js';

const valid = { DATABASE_URL: 'postgres://db', REDIS_URL: 'redis://r', API_PORT: '4000' };

describe('loadConfig', () => {
  it('reads the environment', () => {
    expect(loadConfig(valid)).toEqual({
      port: 4000,
      databaseUrl: 'postgres://db',
      redisUrl: 'redis://r',
    });
  });

  it('defaults the port to 3000', () => {
    expect(loadConfig({ ...valid, API_PORT: undefined }).port).toBe(3000);
  });

  it.each([
    ['a bad port', { ...valid, API_PORT: 'abc' }, 'API_PORT'],
    ['no database url', { ...valid, DATABASE_URL: undefined }, 'DATABASE_URL'],
    ['no redis url', { ...valid, REDIS_URL: undefined }, 'REDIS_URL'],
  ])('rejects %s', (_case, env, message) => {
    expect(() => loadConfig(env)).toThrow(message);
  });
});
