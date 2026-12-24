import type { AuthResponse, AuthUser, Role } from '@orkivo/shared';
import { ApiClient } from '../lib/api-client';
import { createApi } from '../lib/api';

interface Account extends AuthUser {
  password: string;
}

function json(status: number, body?: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as Response;
}

const fail = (status: number, code: string, message: string) =>
  json(status, { error: { code, message } });

const publicUser = ({ id, email, role }: Account): AuthUser => ({ id, email, role });

/**
 * An in-memory stand-in for the API, close enough to drive the UI: accounts,
 * the refresh cookie (one flag), access tokens and role checks.
 */
export function createFakeApi() {
  const accounts: Account[] = [];
  const state = {
    /** The browser has a valid refresh cookie for this user id. */
    sessionUserId: null as string | null,
    tokens: new Map<string, string>(),
    unreachable: false,
    calls: [] as string[],
  };

  const issue = (account: Account): AuthResponse => {
    const token = `token-${state.tokens.size + 1}`;
    state.tokens.set(token, account.id);
    state.sessionUserId = account.id;
    return { accessToken: token, expiresIn: 900, user: publicUser(account) };
  };

  const handle = (url: string, init: RequestInit): Response => {
    const method = init.method ?? 'GET';
    state.calls.push(`${method} ${url}`);
    if (state.unreachable) throw new TypeError('fetch failed');
    const body = init.body ? (JSON.parse(init.body as string) as Record<string, string>) : {};
    const caller = accounts.find(
      (account) =>
        account.id ===
        state.tokens.get(
          ((init.headers as Record<string, string>).Authorization ?? '').replace('Bearer ', ''),
        ),
    );

    switch (`${method} ${url}`) {
      case 'POST /api/auth/refresh': {
        const account = accounts.find((a) => a.id === state.sessionUserId);
        return account ? json(200, issue(account)) : fail(401, 'UNAUTHORIZED', 'No session');
      }
      case 'POST /api/auth/login': {
        const account = accounts.find((a) => a.email === body.email);
        return account && account.password === body.password
          ? json(200, issue(account))
          : fail(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect');
      }
      case 'POST /api/auth/register': {
        if (accounts.some((a) => a.email === body.email)) {
          return fail(409, 'CONFLICT', 'An account with this email already exists');
        }
        return json(201, issue(addAccount(body.email!, body.password!, 'viewer')));
      }
      case 'POST /api/auth/logout':
        state.sessionUserId = null;
        return json(204);
      case 'GET /api/users':
        if (!caller) return fail(401, 'UNAUTHORIZED', 'Authentication required');
        if (caller.role !== 'admin') return fail(403, 'FORBIDDEN', 'Needs the admin role');
        return json(200, accounts.map(publicUser));
    }
    const roleChange = /^PATCH \/api\/users\/(.+)\/role$/.exec(`${method} ${url}`);
    if (roleChange) {
      const account = accounts.find((a) => a.id === roleChange[1]);
      if (!account) return fail(404, 'NOT_FOUND', 'User not found');
      account.role = body.role as Role;
      return json(200, publicUser(account));
    }
    return fail(404, 'NOT_FOUND', `No fake route for ${method} ${url}`);
  };

  const fetchFn = (url: string, init: RequestInit = {}): Promise<Response> => {
    try {
      return Promise.resolve(handle(url, init));
    } catch (error) {
      return Promise.reject(error as Error);
    }
  };

  function addAccount(email: string, password: string, role: Role): Account {
    const account = { id: `id-${accounts.length + 1}`, email, password, role };
    accounts.push(account);
    return account;
  }

  return {
    state,
    accounts,
    addAccount,
    /** Pretend the browser already holds a refresh cookie for this account. */
    signIn: (account: Account) => {
      state.sessionUserId = account.id;
    },
    api: createApi(new ApiClient('/api', fetchFn as unknown as typeof fetch)),
  };
}
