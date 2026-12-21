import { getDatabaseUrl } from './config.js';

describe('getDatabaseUrl', () => {
  it('returns the configured url', () => {
    expect(getDatabaseUrl({ DATABASE_URL: 'postgres://localhost/x' })).toBe(
      'postgres://localhost/x',
    );
  });

  it('fails clearly when the url is missing', () => {
    expect(() => getDatabaseUrl({})).toThrow('DATABASE_URL is not set');
  });
});
