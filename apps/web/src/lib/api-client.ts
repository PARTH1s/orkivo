import type { ApiErrorBody, AuthResponse, ErrorCode, ValidationIssue } from '@orkivo/shared';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode | 'NETWORK',
    message: string,
    readonly details?: ValidationIssue[],
  ) {
    super(message);
  }
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  /** Send the access token and refresh it on 401. Default true. */
  auth?: boolean;
}

export type SessionListener = (session: AuthResponse | null) => void;

/**
 * Talks to the API. Keeps the access token in memory only (never in
 * localStorage, where any injected script could read it). When a request gets
 * 401 it refreshes the session once and retries; parallel requests that hit
 * 401 together share that single refresh call.
 */
export class ApiClient {
  private accessToken: string | null = null;
  private refreshing: Promise<AuthResponse | null> | null = null;
  private readonly listeners = new Set<SessionListener>();

  constructor(
    private readonly baseUrl = '/api',
    private readonly fetchFn: typeof fetch = (...args) => fetch(...args),
  ) {}

  /** Called with the new session after login or refresh, and with null when it ends. */
  onSessionChange(listener: SessionListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  setSession(session: AuthResponse | null): void {
    this.accessToken = session?.accessToken ?? null;
    for (const listener of this.listeners) listener(session);
  }

  async request<T>(path: string, { method = 'GET', body, auth = true }: RequestOptions = {}) {
    const tokenUsed = auth ? this.accessToken : null;
    let response = await this.send(path, method, body, tokenUsed);

    if (response.status === 401 && auth) {
      // Another request may already have refreshed while this one was in flight.
      const fresh =
        this.accessToken && this.accessToken !== tokenUsed
          ? this.accessToken
          : (await this.refresh())?.accessToken;
      if (fresh) response = await this.send(path, method, body, fresh);
    }
    return parse<T>(response);
  }

  /**
   * Swaps the refresh cookie for a new access token. Returns null when there
   * is no valid session. Only one refresh runs at a time; callers that arrive
   * while it runs get the same result.
   */
  refresh(): Promise<AuthResponse | null> {
    this.refreshing ??= this.doRefresh().finally(() => {
      this.refreshing = null;
    });
    return this.refreshing;
  }

  private async doRefresh(): Promise<AuthResponse | null> {
    const response = await this.send('/auth/refresh', 'POST', undefined, null);
    if (response.status === 401) {
      this.setSession(null);
      return null;
    }
    const session = await parse<AuthResponse>(response);
    this.setSession(session);
    return session;
  }

  private async send(
    path: string,
    method: string,
    body: unknown,
    token: string | null,
  ): Promise<Response> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`;
    try {
      return await this.fetchFn(`${this.baseUrl}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        credentials: 'same-origin',
      });
    } catch {
      throw new ApiError(0, 'NETWORK', 'Cannot reach the server. Check your connection.');
    }
  }
}

async function parse<T>(response: Response): Promise<T> {
  if (response.ok) {
    return (response.status === 204 ? undefined : await response.json()) as T;
  }
  const body = (await response.json().catch(() => null)) as ApiErrorBody | null;
  if (body?.error) {
    throw new ApiError(response.status, body.error.code, body.error.message, body.error.details);
  }
  throw new ApiError(response.status, 'INTERNAL', `Request failed (${response.status})`);
}
