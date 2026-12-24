import type { AuthResponse, AuthUser, LoginInput, RegisterInput, Role } from '@orkivo/shared';
import { ApiClient } from './api-client';

export function createApi(client = new ApiClient()) {
  return {
    client,
    auth: {
      async login(input: LoginInput) {
        const session = await client.request<AuthResponse>('/auth/login', {
          method: 'POST',
          body: input,
          auth: false,
        });
        client.setSession(session);
        return session;
      },
      async register(input: RegisterInput) {
        const session = await client.request<AuthResponse>('/auth/register', {
          method: 'POST',
          body: input,
          auth: false,
        });
        client.setSession(session);
        return session;
      },
      async logout() {
        try {
          await client.request<void>('/auth/logout', { method: 'POST', auth: false });
        } finally {
          client.setSession(null);
        }
      },
    },
    users: {
      list: () => client.request<AuthUser[]>('/users'),
      setRole: (id: string, role: Role) =>
        client.request<AuthUser>(`/users/${id}/role`, { method: 'PATCH', body: { role } }),
    },
  };
}

export type Api = ReturnType<typeof createApi>;
