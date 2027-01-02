import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router-dom';
import { FeedbackProvider } from '@orvya/ui';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import AdminPage from './AdminPage';

const access = vi.hoisted(() => ({ admin: true }));
vi.mock('@/lib/auth', async (original) => ({
  ...(await original<typeof import('@/lib/auth')>()),
  useMe: () => ({ user: { id: 'u1', name: 'Pessoa Teste' }, features: {}, plan: null }),
  usePerms: () => ({ can: () => access.admin, feature: () => true, readOnly: false }),
}));
afterEach(() => {
  cleanup();
  access.admin = true;
  vi.restoreAllMocks();
});

const Address = () => <output>{useLocation().pathname}</output>;
function open(path: string) {
  vi.spyOn(api, 'get').mockResolvedValue({} as never);
  const router = createMemoryRouter(
    [
      { path: '/app/config', element: <AdminPage /> },
      { path: '/app/config/:tab/*', element: <AdminPage /> },
      { path: '*', element: <Address /> },
    ],
    { initialEntries: [path] },
  );
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <FeedbackProvider>
        <RouterProvider router={router} />
      </FeedbackProvider>
    </QueryClientProvider>,
  );
  return router;
}

it('sem parte no endereço, abre o Início, com um cartão por configuração', async () => {
  open('/app/config');
  const card = await screen.findByRole('link', { name: /^Feriados/ });
  expect(card.getAttribute('href')).toBe('/app/config/holidays');
  expect(screen.getByRole('heading', { name: 'Início' })).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'Processos e agenda' })).toBeTruthy();
});

it('o endereço antigo leva à página de agora, e o que não existe, ao Início', async () => {
  open('/app/config/notifications');
  expect(await screen.findByText('/app/profile/notifications')).toBeTruthy();
  cleanup();
  const router = open('/app/config/inexistente');
  await waitFor(() => expect(router.state.location.pathname).toBe('/app/config'));
});

it('quem não administra abre o Início e os dados, mas não as páginas do escritório', async () => {
  access.admin = false;
  open('/app/config/office');
  expect(screen.getByText('Acesso restrito')).toBeTruthy();
  cleanup();
  open('/app/config/data');
  const download = vi.spyOn(api, 'download').mockResolvedValue(undefined);
  fireEvent.click(await screen.findByRole('button', { name: 'Exportar contatos' }));
  await waitFor(() => expect(download).toHaveBeenCalledWith('/contacts/export', {}, 'contatos.xlsx'));
});

it('a planilha de processos leva os ativos e os encerrados', async () => {
  open('/app/config/data');
  const download = vi.spyOn(api, 'download').mockResolvedValue(undefined);
  fireEvent.click(await screen.findByRole('button', { name: 'Exportar processos' }));
  await waitFor(() =>
    expect(download).toHaveBeenCalledWith(
      '/matters/export',
      { filters: JSON.stringify({ status: 'ALL' }) },
      'processos.xlsx',
    ),
  );
});
