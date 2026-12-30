import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { FeedbackProvider } from '@orvya/ui';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import ContactDetailPage from './ContactDetailPage';

const features = vi.hoisted(() => ({ contactOverview: false }));
vi.mock('@/lib/auth', () => ({
  useMe: () => ({ user: { id: 'u1' }, features }),
  usePerms: () => ({ readOnly: false, can: () => true, canCreateActivity: () => true }),
}));
vi.mock('@/app/quickAdd', () => ({ useQuickAdd: () => vi.fn() }));
vi.mock('@/modules/odsign/api', () => ({ useOdsignEnabled: () => false }));
vi.mock('@/modules/messages/SendMessageModal', () => ({ SendMessageModal: () => null }));
vi.mock('@/modules/odsign/ContactSignaturesTab', () => ({ ContactSignaturesTab: () => null }));
vi.mock('@/modules/charges/api', () => ({ useContactChargesEnabled: () => false }));
vi.mock('@/modules/charges/ContactChargesTab', () => ({ ContactChargesTab: () => null }));
vi.mock('@/modules/captain/CaptainCards', () => ({ ContactCaptainCard: () => null }));
vi.mock('../tags/TagPicker', () => ({ TagPicker: () => null }));

const clients: QueryClient[] = [];
afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  vi.restoreAllMocks();
  features.contactOverview = false;
});

const contact = {
  id: 'c1',
  name: 'Ana',
  kind: 'PERSON',
  isClient: true,
  phones: [],
  emails: [],
  websites: [],
  addresses: [],
};

function renderTab(tab: string, related: (url: string, params?: Record<string, unknown>) => unknown) {
  const get = vi.spyOn(api, 'get').mockImplementation((async (
    url: string,
    params?: Record<string, unknown>,
  ) => {
    if (url === '/contacts/c1') return contact;
    if (url === '/contacts/c1/summary')
      return { counts: { matters: 1829 }, expenses: null, honoraries: null };
    return related(url, params);
  }) as typeof api.get);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <FeedbackProvider>
        <MemoryRouter initialEntries={[`/app/contacts/c1/${tab}`]}>
          <Routes>
            <Route path="/app/contacts/:id/:tab" element={<ContactDetailPage />} />
          </Routes>
        </MemoryRouter>
      </FeedbackProvider>
    </QueryClientProvider>,
  );
  return get;
}

it('a aba Processos pagina e informa o total, sem parar em 200', async () => {
  const get = renderTab('matters', (_url, params) => ({
    items: [
      { id: 'm', title: params?.cursor ? 'Da página 2' : 'Da página 1', type: 'CASE', status: 'ACTIVE' },
    ],
    nextCursor: params?.cursor ? null : 'x',
    total: 1829,
  }));
  expect(await screen.findByText('Da página 1')).toBeTruthy();
  expect(document.body.textContent).toContain('1.829');
  fireEvent.click(screen.getByRole('button', { name: 'Próxima página' }));
  expect(await screen.findByText('Da página 2')).toBeTruthy();
  expect(get).toHaveBeenLastCalledWith(
    '/contacts/c1/related/matters',
    { limit: 30, cursor: expect.any(String), kind: undefined },
    expect.anything(),
  );
});

it('adiantamentos e despesas são recortados no servidor', async () => {
  const get = renderTab('expenses', () => ({ items: [], nextCursor: null, total: 0 }));
  expect(await screen.findByText('Nenhum adiantamento encontrado')).toBeTruthy();
  fireEvent.click(screen.getByRole('tab', { name: 'Despesas' }));
  await waitFor(() =>
    expect(get).toHaveBeenLastCalledWith(
      '/contacts/c1/related/expenses',
      { limit: 30, cursor: undefined, kind: 'CLIENT_EXPENSE' },
      expect.anything(),
    ),
  );
});

it('a Visão geral mostra a linha do tempo e o que está em aberto, e filtra por pesquisa', async () => {
  features.contactOverview = true;
  const get = renderTab('overview', (url) => {
    if (url === '/contacts/c1/peek')
      return {
        matters: { total: 0, active: 0, items: [] },
        charges: null,
        activities: {
          total: 1,
          overdue: 0,
          items: [
            {
              id: 'a1',
              type: 'TASK',
              title: 'Ligar para a cliente',
              dueDate: '2099-01-10T00:00:00.000Z',
              startAt: null,
              allDay: false,
              overdue: false,
              responsibleName: 'Bruno',
            },
          ],
        },
        whatsapp: null,
      };
    if (url === '/contacts/c1/timeline')
      return {
        items: [
          {
            id: 'NOTE:n1',
            kind: 'NOTE',
            at: '2026-12-28T15:00:00.000Z',
            dateOnly: false,
            title: 'Consulta inicial',
            text: 'Trouxe os documentos',
            by: 'Bruno',
            status: null,
            targetId: 'k1',
            matter: null,
          },
        ],
        nextCursor: null,
        types: ['NOTE', 'ACTIVITY'],
      };
    return [];
  });
  expect(await screen.findByText('Trouxe os documentos')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Consulta inicial' }).getAttribute('href')).toBe(
    '/app/consultations/k1',
  );
  // A atividade abre por cima da ficha.
  expect((await screen.findByRole('link', { name: 'Ligar para a cliente' })).getAttribute('href')).toBe(
    '/app/contacts/c1/overview?activity=a1',
  );
  fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar na linha do tempo' }), {
    target: { value: 'documentos' },
  });
  await waitFor(() =>
    expect(get).toHaveBeenCalledWith(
      '/contacts/c1/timeline',
      expect.objectContaining({ q: 'documentos' }),
      expect.anything(),
    ),
  );
});

it('numa API sem a Visão geral, a ficha abre no Cadastro', async () => {
  const get = renderTab('overview', () => []);
  expect(await screen.findByText('Identificação')).toBeTruthy();
  expect(screen.queryByText('Visão geral')).toBeNull();
  expect(get).not.toHaveBeenCalledWith('/contacts/c1/timeline', expect.anything(), expect.anything());
});
