import { jest } from '@jest/globals';
import type { AuthResponse } from '@orkivo/shared';
import { ApiClient, ApiError } from './api-client';

const user = { id: 'u1', email: 'a@b.co', role: 'viewer' as const };

function json(status: number, body?: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => (body === undefined ? Promise.reject(new Error('no body')) : Promise.resolve(body)),
  } as Response;
}

const session = (token: string): AuthResponse => ({ accessToken: token, expiresIn: 900, user });

/**
 * A fake API: /data answers 200 only with the current valid token. Refresh
 * takes a moment, so parallel callers really overlap.
 */
function fakeServer() {
  const state = { validToken: 'token-2', refreshCalls: 0, refreshWorks: true };
  const fetchFn = jest.fn(async (url: string, init: RequestInit) => {
    const auth = (init.headers as Record<string, string>).Authorization;
    if (url === '/api/auth/refresh') {
      state.refreshCalls++;
      await new Promise((resolve) => setTimeout(resolve, 20));
      return state.refreshWorks
        ? json(200, session(state.validToken))
        : json(401, { error: { code: 'UNAUTHORIZED', message: 'Session expired' } });
    }
    if (auth !== `Bearer ${state.validToken}`) {
      return json(401, { error: { code: 'UNAUTHORIZED', message: 'Expired' } });
    }
    return json(200, { url });
  });
  return { state, fetchFn, client: new ApiClient('/api', fetchFn as unknown as typeof fetch) };
}

describe('ApiClient', () => {
  it('sends the access token', async () => {
    const { client, fetchFn } = fakeServer();
    client.setSession(session('token-2'));
    await expect(client.request('/data')).resolves.toEqual({ url: '/api/data' });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('refreshes once for many parallel 401s, then retries all of them', async () => {
    const { client, state } = fakeServer();
    client.setSession(session('token-1')); // expired

    const results = await Promise.all(
      ['/a', '/b', '/c', '/d', '/e'].map((path) => client.request(path)),
    );

    expect(results).toEqual(['/a', '/b', '/c', '/d', '/e'].map((p) => ({ url: `/api${p}` })));
    expect(state.refreshCalls).toBe(1);
  });

  it('retries with the new token without refreshing again when another request already did', async () => {
    const { client, state, fetchFn } = fakeServer();
    client.setSession(session('token-1'));
    // First request refreshes. A second one, sent with the old token before the
    // refresh finished, comes back 401 after it: it must reuse the new token.
    const first = client.request('/a');
    await new Promise((resolve) => setTimeout(resolve, 5));
    fetchFn.mockImplementationOnce(async () => {
      await new Promise((resolve) => setTimeout(resolve, 40));
      return json(401, { error: { code: 'UNAUTHORIZED', message: 'Expired' } });
    });
    const second = client.request('/b');
    await Promise.all([first, second]);
    expect(state.refreshCalls).toBe(1);
  });

  it('ends the session once when the refresh fails, and rejects every request', async () => {
    const { client, state } = fakeServer();
    state.refreshWorks = false;
    client.setSession(session('token-1'));
    const listener = jest.fn();
    client.onSessionChange(listener);

    const results = await Promise.allSettled([client.request('/a'), client.request('/b')]);

    expect(results.map((result) => result.status)).toEqual(['rejected', 'rejected']);
    const reason = (results[0] as PromiseRejectedResult).reason as ApiError;
    expect(reason).toBeInstanceOf(ApiError);
    expect(reason.status).toBe(401);
    expect(state.refreshCalls).toBe(1);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith(null);
  });

  it('does not loop when the retried request is still 401', async () => {
    const { client, state, fetchFn } = fakeServer();
    state.validToken = 'never-matches';
    client.setSession(session('token-1'));
    fetchFn.mockImplementation((url: string) =>
      Promise.resolve(
        url === '/api/auth/refresh'
          ? json(200, session('token-3'))
          : json(401, { error: { code: 'UNAUTHORIZED', message: 'No' } }),
      ),
    );
    await expect(client.request('/a')).rejects.toMatchObject({ status: 401 });
    expect(fetchFn).toHaveBeenCalledTimes(3); // request, refresh, one retry
  });

  it('does not refresh for public requests', async () => {
    const { client, state } = fakeServer();
    await expect(client.request('/a', { auth: false })).rejects.toMatchObject({ status: 401 });
    expect(state.refreshCalls).toBe(0);
  });

  it('turns API errors into ApiError with code and details', async () => {
    const details = [{ path: 'email', message: 'Invalid email' }];
    const client = new ApiClient('/api', () =>
      Promise.resolve(json(400, { error: { code: 'VALIDATION_FAILED', message: 'Bad', details } })),
    );
    await expect(client.request('/x', { auth: false })).rejects.toMatchObject({
      status: 400,
      code: 'VALIDATION_FAILED',
      message: 'Bad',
      details,
    });
  });

  it('reports a network failure as NETWORK', async () => {
    const client = new ApiClient('/api', () => Promise.reject(new TypeError('fetch failed')));
    await expect(client.request('/x')).rejects.toMatchObject({ status: 0, code: 'NETWORK' });
  });

  it('returns undefined for 204 responses', async () => {
    const client = new ApiClient('/api', () => Promise.resolve(json(204)));
    await expect(client.request('/x', { auth: false })).resolves.toBeUndefined();
  });
});
