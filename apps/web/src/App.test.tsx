/** @jest-environment jsdom */
import { jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { App } from './App';

function renderApp() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>,
  );
}

function mockFetch(response: { ok: boolean; status: number; body?: unknown }) {
  globalThis.fetch = jest.fn(() =>
    Promise.resolve({
      ok: response.ok,
      status: response.status,
      json: () => Promise.resolve(response.body),
    } as Response),
  );
}

describe('App', () => {
  it('shows the API status', async () => {
    mockFetch({ ok: true, status: 200, body: { status: 'ok', service: 'api' } });
    renderApp();
    expect(await screen.findByText('API: ok')).toBeTruthy();
  });

  it('shows when the API is unreachable', async () => {
    mockFetch({ ok: false, status: 502 });
    renderApp();
    expect(await screen.findByText('API: unreachable')).toBeTruthy();
  });
});
