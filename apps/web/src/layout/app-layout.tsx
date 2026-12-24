import type { Role } from '@orkivo/shared';
import { LayoutDashboard, LogOut, Users, Workflow, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { NavLink, Outlet } from 'react-router';
import { useAuth, useUser } from '../auth/auth-context';
import { useCan } from '../auth/guards';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { cn } from '../lib/cn';

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  role?: Role;
}

const NAV: NavItem[] = [
  { to: '/', label: 'Overview', icon: LayoutDashboard },
  { to: '/users', label: 'Users', icon: Users, role: 'admin' },
];

function NavEntry({ item }: { item: NavItem }) {
  const allowed = useCan(item.role ?? 'viewer');
  if (!allowed) return null;
  const Icon = item.icon;
  return (
    <NavLink
      to={item.to}
      end={item.to === '/'}
      className={({ isActive }) =>
        cn(
          'flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium',
          isActive
            ? 'bg-brand-50 text-brand-700 dark:bg-brand-700/20 dark:text-brand-100'
            : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800',
        )
      }
    >
      <Icon aria-hidden className="size-4" />
      {item.label}
    </NavLink>
  );
}

export function AppLayout() {
  const user = useUser();
  const { logout } = useAuth();
  const [leaving, setLeaving] = useState(false);

  return (
    <div className="flex min-h-screen">
      <aside className="flex w-60 shrink-0 flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2 px-5 py-5">
          <Workflow aria-hidden className="size-6 text-brand-600" />
          <span className="text-lg font-semibold">Orkivo</span>
        </div>
        <nav aria-label="Main" className="flex flex-1 flex-col gap-1 px-3">
          {NAV.map((item) => (
            <NavEntry key={item.to} item={item} />
          ))}
        </nav>
        <div className="border-t border-slate-200 p-4 dark:border-slate-800">
          <p className="truncate text-sm font-medium" title={user.email}>
            {user.email}
          </p>
          <div className="mt-1 flex items-center justify-between">
            <Badge tone="brand">{user.role}</Badge>
            <Button
              variant="ghost"
              loading={leaving}
              onClick={() => {
                setLeaving(true);
                void logout().finally(() => setLeaving(false));
              }}
              className="px-2 py-1"
            >
              {!leaving && <LogOut aria-hidden className="size-4" />}
              Log out
            </Button>
          </div>
        </div>
      </aside>
      <main className="min-w-0 flex-1 p-8">
        <Outlet />
      </main>
    </div>
  );
}

export function PageHeader({ title, description }: { title: string; description?: string }) {
  return (
    <header className="mb-6">
      <h1 className="text-2xl font-semibold">{title}</h1>
      {description && <p className="mt-1 text-slate-500">{description}</p>}
    </header>
  );
}
