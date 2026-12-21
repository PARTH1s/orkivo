import { healthy, SERVICE_NAMES } from './health.js';

describe('healthy', () => {
  it.each(SERVICE_NAMES)('reports %s as ok', (service) => {
    expect(healthy(service)).toEqual({ status: 'ok', service });
  });
});
