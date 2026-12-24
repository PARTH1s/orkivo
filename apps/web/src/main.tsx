import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router';
import './index.css';
import { createApi } from './lib/api';
import { createQueryClient, Providers } from './providers';
import { buildRoutes } from './router';

const root = document.getElementById('root');
if (!root) throw new Error('Root element not found');

const router = createBrowserRouter(buildRoutes());

createRoot(root).render(
  <StrictMode>
    <Providers api={createApi()} queryClient={createQueryClient()}>
      <RouterProvider router={router} />
    </Providers>
  </StrictMode>,
);
