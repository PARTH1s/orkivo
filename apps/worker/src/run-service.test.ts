import { jest } from '@jest/globals';
import { runService } from './run-service.js';

describe('runService', () => {
  it('starts, then removes its signal handlers when stopped', () => {
    const log = jest.spyOn(console, 'log').mockImplementation(() => {});
    const before = process.listenerCount('SIGTERM');

    runService('worker');
    expect(process.listenerCount('SIGTERM')).toBe(before + 1);

    const stop = process.listeners('SIGTERM').at(-1);
    stop?.('SIGTERM');
    expect(process.listenerCount('SIGTERM')).toBe(before);
    expect(log).toHaveBeenLastCalledWith('worker stopped');
    log.mockRestore();
  });
});
