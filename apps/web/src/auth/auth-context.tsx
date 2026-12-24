import type { AuthUser, LoginInput, RegisterInput } from '@orkivo/shared';
import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { Api } from '../lib/api';

export type AuthState =
  | { status: 'loading' }
  | { status: 'authenticated'; user: AuthUser }
  | { status: 'anonymous' }
  /** The API could not be reached while restoring the session. */
  | { status: 'error'; error: unknown };

interface AuthContextValue {
  state: AuthState;
  api: Api;
  login: (input: LoginInput) => Promise<void>;
  register: (input: RegisterInput) => Promise<void>;
  logout: () => Promise<void>;
  retry: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ api, children }: { api: Api; children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const queryClient = useQueryClient();

  // Every login, refresh and logout goes through the client; mirror it here.
  useEffect(
    () =>
      api.client.onSessionChange((session) => {
        if (session) {
          setState({ status: 'authenticated', user: session.user });
        } else {
          setState({ status: 'anonymous' });
          // Data loaded for the previous user must not show for the next one.
          queryClient.clear();
        }
      }),
    [api, queryClient],
  );

  // On page load, the refresh cookie (if any) restores the session.
  useEffect(() => {
    api.client.refresh().catch((error: unknown) => setState({ status: 'error', error }));
  }, [api, attempt]);

  const login = useCallback(async (input: LoginInput) => void (await api.auth.login(input)), [api]);
  const register = useCallback(
    async (input: RegisterInput) => void (await api.auth.register(input)),
    [api],
  );
  const logout = useCallback(() => api.auth.logout(), [api]);
  const retry = useCallback(() => {
    setState({ status: 'loading' });
    setAttempt((n) => n + 1);
  }, []);

  const value = useMemo(
    () => ({ state, api, login, register, logout, retry }),
    [state, api, login, register, logout, retry],
  );
  return <AuthContext value={value}>{children}</AuthContext>;
}

export function useAuth(): AuthContextValue {
  const context = use(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}

/** The logged-in user. Only for components rendered behind RequireAuth. */
export function useUser(): AuthUser {
  const { state } = useAuth();
  if (state.status !== 'authenticated') throw new Error('useUser needs a logged-in user');
  return state.user;
}
