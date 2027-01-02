import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { FeedbackProvider } from '@orvya/ui';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import MattersListPage from './MattersListPage';

const quickAdd = vi.hoisted(() => vi.fn());
vi.mock('@/lib/auth', () => ({
  useMe: () => ({ user: { id: 'u1', name: 'Pessoa' } }),
  usePerms: () => ({ readOnly: false, can: () => true, feature: () => true, canCreateActivity: () => true }),
}));
vi.mock('@/app/quickAdd', () => ({ useQuickAdd: () => quickAdd }));
vi.mock('@/modules/views/ListPageActions', () => ({ ListPageActions: () => null }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  quickAdd.mockClear();
  localStorage.clear();
});

it('a prévia do processo abre pelo botão da linha, com o que está em aberto, e cria já ligado a ele', async () => {
  vi.spyOn(api, 'post').mockResolvedValue({
    items: [
      {
        id: 'm1',
        title: 'Ana x Banco',
        type: 'LAWSUIT',
        status: 'ACTIVE',
        recordNumber: '0001',
        cnjNumber: null,
        clientNames: ['Ana'],
        clientIds: ['c1'],
        attachedCount: 0,
        tags: [],
      },
    ],
    total: 1,
    grandTotal: 1,
    nextCursor: null,
  } as never);
  const get = vi.spyOn(api, 'get').mockImplementation(async (url) =>
    url === '/matters/m1/peek'
      ? ({
          deadlines: {
            total: 14,
            overdue: 12,
            items: [
              {
                id: 'a1',
                type: 'DEADLINE',
                title: 'Contestação',
                dueDate: '2099-01-10T00:00:00.000Z',
                startAt: null,
                allDay: false,
                overdue: false,
                responsibleName: 'Bruno',
              },
            ],
          },
          charges: null,
          parties: {
            total: 1,
            items: [{ id: 'p1', contactId: 'c1', name: 'Ana', isClient: true, roleName: 'Autor' }],
          },
        } as never)
      : ([] as never),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <FeedbackProvider>
          <MattersListPage />
        </FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const button = await screen.findByRole('button', { name: 'Prévia de Ficha 0001' });
  // O resumo só é consultado quando a prévia abre.
  expect(get).not.toHaveBeenCalledWith('/matters/m1/peek', undefined, expect.anything());
  fireEvent.click(button);
  const drawer = await screen.findByRole('dialog', { name: 'Ficha 0001' });
  expect(await within(drawer).findByRole('link', { name: 'Contestação' })).toBeTruthy();
  // O total de atrasados vem do servidor: a prévia só lista os cinco primeiros.
  expect(within(drawer).getByText('12 atrasados')).toBeTruthy();
  expect(within(drawer).getByRole('link', { name: 'Ana' }).getAttribute('href')).toBe(
    '/app/contacts/c1/data',
  );
  expect(within(drawer).getByRole('link', { name: 'Abrir processo' }).getAttribute('href')).toBe(
    '/app/matters/m1',
  );
  fireEvent.click(within(drawer).getByRole('button', { name: 'Adicionar tarefa' }));
  expect(quickAdd).toHaveBeenCalledWith('TASK', expect.objectContaining({ matterId: 'm1', contactId: 'c1' }));
  client.clear();
});
