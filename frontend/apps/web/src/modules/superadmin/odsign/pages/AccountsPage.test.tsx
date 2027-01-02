import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { FeedbackProvider } from '@orvya/ui';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api';
import { OdsProvider } from '../client';
import AccountsPage from './AccountsPage';

const perms = vi.hoisted(() => ({ canWrite: true, canOpen: () => true }));
vi.mock('../../ui', async (original) => ({
  ...(await original<typeof import('../../ui')>()),
  useSaPerms: () => perms,
}));
const http = vi.hoisted(() => ({ get: vi.fn(), response: vi.fn() }));
vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>();
  return { ...real, api: { ...real.api, get: http.get, response: http.response } };
});
afterEach(cleanup);

const account = (id: number, name: string) => ({
  id,
  name,
  document: null,
  email: `conta${id}@example.test`,
  status: 'active',
  plan: 'Gratuito',
  plan_id: 1,
  users_count: 1,
  envelopes_month: 0,
  last_activity_at: null,
  custom_limits: {},
  created_at: '2026-12-01',
  situation: { label: 'Ativa', tone: 'success', reason: null },
});
const list = (...accounts: ReturnType<typeof account>[]) => ({
  props: {
    kpis: {
      accounts_active: accounts.length,
      accounts_suspended: 0,
      accounts_new: 0,
      users: 2,
      users_active_7d: 0,
      users_blocked: 0,
      envelopes_month: 0,
    },
    can: {
      accounts: true,
      users: true,
      team: true,
      billing: true,
      plans: true,
      support: true,
      links: true,
    },
    accounts: {
      data: accounts,
      meta: { current_page: 1, last_page: 1, per_page: 20, total: accounts.length },
    },
    counts: { active: accounts.length, suspended: 0 },
    signalViews: {},
    plans: [],
  },
});

function open() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/superadmin/odsign/accounts']}>
        <FeedbackProvider>
          <OdsProvider
            connection={{
              state: 'on',
              url: 'https://odsign.test',
              keyId: 'k',
              person: null,
              modules: ['accounts', 'users'],
              message: null,
            }}
          >
            <AccountsPage />
          </OdsProvider>
        </FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

it('na exclusão em lote recusada em parte, relê a lista e deixa marcada só a conta que ficou', async () => {
  const refusal = '1 conta excluída. 1 não foi excluída.';
  const kept = account(2, 'Rocha Imóveis');
  http.get.mockResolvedValueOnce(list(account(1, 'Silva Contabilidade'), kept)).mockResolvedValue(list(kept));
  http.response.mockRejectedValue(new ApiError(422, 'VALIDATION_ERROR', refusal, { fieldErrors: [] }));
  open();
  fireEvent.click(await screen.findByRole('checkbox', { name: 'Selecionar Silva Contabilidade' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Selecionar Rocha Imóveis' }));
  const bar = () => screen.getByRole('region', { name: 'Ações em lote' });
  expect(bar().textContent).toContain('2 selecionados');
  fireEvent.click(within(bar()).getByRole('button', { name: 'Excluir' }));
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Excluir' }));

  expect(await screen.findByText(refusal)).toBeTruthy();
  expect(http.response).toHaveBeenCalledWith('POST', '/superadmin/odsign/data/contas/lote', {
    action: 'delete',
    ids: [1, 2],
  });
  await waitFor(() => expect(screen.queryByText('Silva Contabilidade')).toBeNull());
  expect(bar().textContent).toContain('1 selecionado');
  const box = screen.getByRole('checkbox', { name: 'Selecionar Rocha Imóveis' });
  expect(box.getAttribute('aria-checked')).toBe('true');
});
