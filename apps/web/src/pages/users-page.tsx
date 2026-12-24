import { ROLES, type AuthUser, type Role } from '@orkivo/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth, useUser } from '../auth/auth-context';
import { Badge } from '../components/ui/badge';
import { Card } from '../components/ui/card';
import { Alert, EmptyState, ErrorState, errorMessage, LoadingState } from '../components/ui/states';
import { PageHeader } from '../layout/app-layout';

export function UsersPage() {
  const { api } = useAuth();
  const me = useUser();
  const queryClient = useQueryClient();
  const users = useQuery({ queryKey: ['users'], queryFn: api.users.list });
  const setRole = useMutation({
    mutationFn: ({ id, role }: { id: string; role: Role }) => api.users.setRole(id, role),
    onSuccess: (updated) =>
      queryClient.setQueryData<AuthUser[]>(['users'], (list) =>
        list?.map((user) => (user.id === updated.id ? updated : user)),
      ),
  });

  return (
    <>
      <PageHeader title="Users" description="Change what each person can do." />
      {setRole.isError && (
        <div className="mb-4 max-w-2xl">
          <Alert>Could not change the role: {errorMessage(setRole.error)}</Alert>
        </div>
      )}
      <Card className="max-w-2xl">
        {users.isPending ? (
          <LoadingState />
        ) : users.isError ? (
          <ErrorState error={users.error} onRetry={() => void users.refetch()} />
        ) : users.data.length === 0 ? (
          <EmptyState title="No users yet" />
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b border-slate-200 text-left text-slate-500 dark:border-slate-800">
              <tr>
                <th className="px-5 py-3 font-medium">Email</th>
                <th className="px-5 py-3 font-medium">Role</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {users.data.map((user) => (
                <tr key={user.id}>
                  <td className="px-5 py-3">{user.email}</td>
                  <td className="px-5 py-3">
                    {user.id === me.id ? (
                      <span className="flex items-center gap-2">
                        <Badge tone="brand">{user.role}</Badge>
                        <span className="text-slate-500">(you)</span>
                      </span>
                    ) : (
                      <select
                        aria-label={`Role of ${user.email}`}
                        value={user.role}
                        disabled={setRole.isPending}
                        onChange={(event) =>
                          setRole.mutate({ id: user.id, role: event.target.value as Role })
                        }
                        className="rounded-md border border-slate-300 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-900"
                      >
                        {ROLES.map((role) => (
                          <option key={role} value={role}>
                            {role}
                          </option>
                        ))}
                      </select>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  );
}
