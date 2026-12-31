import type { ReactNode } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { FeedbackProvider } from '@orvya/ui';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import WorkspacePage from './WorkspacePage';

vi.mock('@/lib/auth', () => ({
  ME_KEY: ['me'],
  useMe: () => ({ user: { id: 'owner' }, tenant: { id: 'office' }, preferences: null }),
  usePerms: () => ({ can: () => false, canCreateActivity: () => true, readOnly: false, member: null }),
}));
vi.mock('@/app/quickAdd', () => ({ useQuickAdd: () => vi.fn() }));
vi.mock('@/modules/activities/ActivityList', () => ({ ActivityList: () => <p>Atividades do dia</p> }));
vi.mock('@/modules/calendar/CalendarPage', () => ({
  default: ({ home }: { home: { onToday: (byKeyboard: boolean) => void } }) => (
    <button onClick={() => home.onToday(false)}>Atividades de hoje</button>
  ),
}));
vi.mock('./TeamQueues', () => ({ QueuePanel: () => null, QueueShortcuts: () => null }));
vi.mock('./WorkspaceOverview', () => ({
  WorkspaceOverview: ({ activities }: { activities: ReactNode }) => <>{activities}</>,
}));

const clients: QueryClient[] = [];
afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  localStorage.clear();
  vi.restoreAllMocks();
});

function open(query = '', total = 1) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  vi.spyOn(api, 'put').mockResolvedValue({} as never);
  vi.spyOn(api, 'get').mockImplementation((async (path: string) =>
    path === '/activities'
      ? { items: total ? [{ id: 'a', title: 'Prazo', type: 'DEADLINE', status: 'OPEN' }] : [], total }
      : []) as typeof api.get);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/app/workspace?${query}`]}>
        <FeedbackProvider>
          <WorkspacePage />
        </FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

it('leva os filtros do endereço para as atividades de hoje e as atrasadas', async () => {
  const filters = { people: ['owner'], roles: ['RESPONSIBLE'], types: ['DEADLINE'], status: 'OPEN' };
  open(new URLSearchParams({ filters: JSON.stringify(filters) }).toString());
  expect(await screen.findByText('Atividades do dia')).toBeTruthy();
  expect(api.get).toHaveBeenCalledWith(
    '/activities',
    expect.objectContaining({
      people: 'owner',
      roles: 'RESPONSIBLE',
      types: 'DEADLINE',
      status: 'OPEN',
      includeOverdue: true,
    }),
    { signal: expect.any(AbortSignal) },
  );
  expect(screen.getByRole('button', { name: 'Filtros (4)' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Adicionar atividade' })).toBeTruthy();
});

it('troca as de hoje pelo calendário de conteúdo e volta', async () => {
  open();
  fireEvent.click(await screen.findByRole('button', { name: 'Calendário de conteúdo' }));
  expect(await screen.findByRole('heading', { name: 'Calendário de conteúdo' })).toBeTruthy();
  fireEvent.click(await screen.findByRole('button', { name: 'Atividades de hoje' }));
  expect(await screen.findByRole('heading', { name: 'Atividades de hoje' })).toBeTruthy();
});

it('sem nenhuma atividade no escritório, fica só o convite para adicionar', async () => {
  open('', 0);
  expect(await screen.findByText('Comece adicionando suas atividades')).toBeTruthy();
  await waitFor(() => expect(screen.queryByRole('group', { name: 'Controles das atividades' })).toBeNull());
});
