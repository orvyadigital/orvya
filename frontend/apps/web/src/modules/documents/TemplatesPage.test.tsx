import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { FeedbackProvider } from '@orvya/ui';
import { afterEach, expect, it, vi } from 'vitest';
import { api, ApiError } from '@/lib/api';
import TemplatesPage from './TemplatesPage';

vi.mock('@/lib/auth', () => ({ usePerms: () => ({ can: () => true, feature: () => true }) }));
vi.mock('@/modules/admin/AdminLayout', () => ({
  AdminLayout: ({ children }: { children: unknown }) => children,
}));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('o modelo em texto não entra por cima do que outra pessoa salvou', async () => {
  const opened = {
    id: 't1',
    title: 'Recibo',
    contentHtml: '<p>Recebi</p>',
    version: 'v1',
    storageKey: null,
    authorName: 'Ana Souza',
    updatedAt: '2027-01-02T12:00:00.000Z',
  };
  let current = opened;
  vi.spyOn(api, 'get').mockImplementation(
    async (path) => (path === '/document-templates' ? [current] : []) as never,
  );
  const put = vi
    .spyOn(api, 'put')
    .mockRejectedValueOnce(
      new ApiError(409, 'VERSION_CONFLICT', 'Este modelo foi alterado por outra pessoa.'),
    )
    .mockResolvedValue({} as never);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <FeedbackProvider>
          <TemplatesPage />
        </FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByText('Recibo'));
  fireEvent.change(await screen.findByLabelText(/^Título/), { target: { value: 'Recibo simples' } });
  current = { ...opened, title: 'Recibo de honorários', version: 'v2' };
  fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));

  const dialog = within(await screen.findByRole('dialog', { name: 'Modelo alterado por outra pessoa' }));
  expect(put.mock.calls[0][2]).toEqual({ 'If-Match': 'v1' });
  fireEvent.click(dialog.getByRole('button', { name: 'Carregar a versão atual' }));
  await waitFor(() =>
    expect(screen.getByLabelText<HTMLInputElement>(/^Título/).value).toBe('Recibo de honorários'),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
  await waitFor(() => expect(put).toHaveBeenCalledTimes(2));
  expect(put.mock.calls[1][2]).toEqual({ 'If-Match': 'v2' });
  client.clear();
});
