/** @jest-environment ./jest.jsdom-env.js */
import { jest } from '@jest/globals';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider, type RouteObject } from 'react-router';
import { createQueryClient, Providers } from './providers';
import { buildRoutes } from './router';
import { createFakeApi } from './testing/fake-api';

// The overview page polls /api/health/ready with plain fetch.
beforeEach(() => {
  globalThis.fetch = jest.fn(() =>
    Promise.resolve({
      status: 200,
      json: () => Promise.resolve({ status: 'ok', checks: { database: 'up', redis: 'up' } }),
    } as Response),
  );
});

function renderApp(
  fake: ReturnType<typeof createFakeApi>,
  path = '/',
  extraPages: RouteObject[] = [],
) {
  const router = createMemoryRouter(buildRoutes(extraPages), { initialEntries: [path] });
  render(
    <Providers api={fake.api} queryClient={createQueryClient()}>
      <RouterProvider router={router} />
    </Providers>,
  );
  return router;
}

async function logIn(email: string, password: string) {
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText('Email'), email);
  await user.type(screen.getByLabelText('Password'), password);
  await user.click(screen.getByRole('button', { name: 'Log in' }));
}

describe('session', () => {
  it('sends a logged-out visitor to login, then back to the page they wanted', async () => {
    const fake = createFakeApi();
    fake.addAccount('admin@example.com', 'long enough pass', 'admin');
    const router = renderApp(fake, '/users');

    expect(await screen.findByRole('heading', { name: 'Log in to Orkivo' })).toBeTruthy();
    await logIn('admin@example.com', 'long enough pass');

    expect(await screen.findByRole('heading', { name: 'Users' })).toBeTruthy();
    expect(router.state.location.pathname).toBe('/users');
  });

  it('keeps the user logged in after a reload', async () => {
    const fake = createFakeApi();
    fake.signIn(fake.addAccount('viewer@example.com', 'long enough pass', 'viewer'));
    renderApp(fake, '/');

    expect(await screen.findByRole('heading', { name: 'Overview' })).toBeTruthy();
    expect(screen.getByText('Signed in as viewer@example.com')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Log in to Orkivo' })).toBeNull();
  });

  it('restores the session with a single refresh call, even in StrictMode', async () => {
    const fake = createFakeApi();
    fake.signIn(fake.addAccount('viewer@example.com', 'long enough pass', 'viewer'));
    renderApp(fake, '/');
    await screen.findByRole('heading', { name: 'Overview' });
    expect(fake.state.calls.filter((call) => call.endsWith('/auth/refresh'))).toHaveLength(1);
  });

  it('sends a logged-in user away from the login page', async () => {
    const fake = createFakeApi();
    fake.signIn(fake.addAccount('viewer@example.com', 'long enough pass', 'viewer'));
    const router = renderApp(fake, '/login');
    expect(await screen.findByRole('heading', { name: 'Overview' })).toBeTruthy();
    expect(router.state.location.pathname).toBe('/');
  });

  it('logs out and returns to the login page', async () => {
    const fake = createFakeApi();
    fake.signIn(fake.addAccount('viewer@example.com', 'long enough pass', 'viewer'));
    renderApp(fake, '/');
    await userEvent.click(await screen.findByRole('button', { name: 'Log out' }));
    expect(await screen.findByRole('heading', { name: 'Log in to Orkivo' })).toBeTruthy();
    expect(fake.state.sessionUserId).toBeNull();
  });

  it('shows a retry screen when the API cannot be reached, and recovers', async () => {
    const fake = createFakeApi();
    fake.signIn(fake.addAccount('viewer@example.com', 'long enough pass', 'viewer'));
    fake.state.unreachable = true;
    renderApp(fake, '/');

    expect(await screen.findByText('Cannot reach Orkivo')).toBeTruthy();
    fake.state.unreachable = false;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'Overview' })).toBeTruthy();
  });
});

describe('login and register forms', () => {
  it('shows the API error for a wrong password', async () => {
    const fake = createFakeApi();
    fake.addAccount('viewer@example.com', 'long enough pass', 'viewer');
    renderApp(fake, '/login');
    await logIn('viewer@example.com', 'wrong password');
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Email or password is incorrect',
    );
  });

  it('checks the fields before calling the API', async () => {
    const fake = createFakeApi();
    renderApp(fake, '/register');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Email'), 'not-an-email');
    await user.type(screen.getByLabelText('Password'), 'short');
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByText('Invalid email address')).toBeTruthy();
    expect(screen.getByText('Password must be at least 12 characters')).toBeTruthy();
    expect(fake.state.calls.some((call) => call.includes('/register'))).toBe(false);
  });

  it('registers a new account and opens the app', async () => {
    const fake = createFakeApi();
    renderApp(fake, '/register');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Email'), 'new@example.com');
    await user.type(screen.getByLabelText('Password'), 'long enough pass');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText('Signed in as new@example.com')).toBeTruthy();
  });
});

describe('roles', () => {
  it('hides admin pages and links from a viewer', async () => {
    const fake = createFakeApi();
    fake.signIn(fake.addAccount('viewer@example.com', 'long enough pass', 'viewer'));
    renderApp(fake, '/users');

    expect(await screen.findByText('You do not have access to this page')).toBeTruthy();
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).queryByRole('link', { name: 'Users' })).toBeNull();
    // The page is hidden before it asks the API for data it would not get.
    expect(fake.state.calls).not.toContain('GET /api/users');
  });

  it('lets an admin change roles of others but not their own', async () => {
    const fake = createFakeApi();
    fake.signIn(fake.addAccount('admin@example.com', 'long enough pass', 'admin'));
    fake.addAccount('viewer@example.com', 'long enough pass', 'viewer');
    renderApp(fake, '/');

    const nav = await screen.findByRole('navigation', { name: 'Main' });
    await userEvent.click(within(nav).getByRole('link', { name: 'Users' }));
    const select = await screen.findByLabelText<HTMLSelectElement>('Role of viewer@example.com');
    expect(screen.queryByLabelText('Role of admin@example.com')).toBeNull();
    expect(screen.getByText('(you)')).toBeTruthy();

    await userEvent.selectOptions(select, 'operator');
    await waitFor(() => expect(fake.accounts[1]!.role).toBe('operator'));
    await waitFor(() => expect(select.value).toBe('operator'));
  });
});

describe('errors', () => {
  it('shows a crash screen inside the layout when a page throws', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const fake = createFakeApi();
    fake.signIn(fake.addAccount('viewer@example.com', 'long enough pass', 'viewer'));
    function Broken(): never {
      throw new Error('kaboom');
    }
    renderApp(fake, '/broken', [{ path: '/broken', element: <Broken /> }]);

    expect(await screen.findByText('This page crashed')).toBeTruthy();
    expect(screen.getByText('kaboom')).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeTruthy();
  });

  it('shows not found for an unknown page', async () => {
    const fake = createFakeApi();
    fake.signIn(fake.addAccount('viewer@example.com', 'long enough pass', 'viewer'));
    renderApp(fake, '/nope');
    expect(await screen.findByText('Page not found')).toBeTruthy();
  });
});
