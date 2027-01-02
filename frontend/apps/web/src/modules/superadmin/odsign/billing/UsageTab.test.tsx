import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { FeedbackProvider } from '@orvya/ui';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { OdsProvider } from '../client';
import { useBillingFilters } from './filters';
import { UsageTab } from './UsageTab';
import type { UsageOverview } from './usage';

vi.mock('../../ui', async (original) => ({
  ...(await original<typeof import('../../ui')>()),
  useSaPerms: () => ({ canWrite: true }),
}));
const http = vi.hoisted(() => ({ response: vi.fn() }));
vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>();
  return { ...real, api: { ...real.api, response: http.response } };
});
afterEach(cleanup);

const USAGE: UsageOverview = {
  view: 'open',
  q: '',
  accounts: [],
  invoices: [
    {
      id: 5,
      account: 'Silva Contabilidade',
      account_id: 1,
      kind: 'usage',
      month: '2026-12-01',
      envelopes: 250,
      free: 0,
      extras: [],
      total: 500,
      status: 'open',
      status_label: 'Em aberto',
      result_label: null,
      next_attempt_at: null,
      paid_at: null,
      late: false,
      invoice_url: 'https://pagamento.test/5',
    },
  ],
  meta: { current_page: 1, last_page: 1, total: 1, per_page: 30 },
  counts: { accounts: 1, open: 1, late: 0, all: 1 },
  stats: { accounts: 1, envelopes: 250, open_value: 500, late_value: 0, late_count: 0, paid_month: 0 },
};

function Page() {
  return <UsageTab usage={USAGE} filters={useBillingFilters()} refreshing={false} />;
}

it('com a cobrança em andamento, a fatura não é cobrada nem dispensada de novo', async () => {
  let answer: (response: unknown) => void = () => {};
  http.response.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <FeedbackProvider>
          <OdsProvider
            connection={{
              state: 'on',
              url: 'https://odsign.test',
              keyId: 'k',
              person: null,
              modules: ['billing'],
              message: null,
            }}
          >
            <Page />
          </OdsProvider>
        </FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const actions = screen.getByRole('button', {
    name: 'Ações da fatura de Silva Contabilidade, dezembro de 2026',
  });
  const waits = async (name: string) =>
    (await screen.findByRole('menuitem', { name })).getAttribute('aria-disabled') === 'true';
  fireEvent.click(actions);
  expect(await waits('Cobrar no cartão agora')).toBe(false);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Cobrar no cartão agora' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Cobrar no cartão' }));
  await waitFor(() => expect(http.response).toHaveBeenCalledTimes(1));

  fireEvent.click(actions);
  expect(await waits('Cobrar no cartão agora')).toBe(true);
  expect(await waits('Dispensar fatura')).toBe(true);
  expect(await waits('Abrir link de pagamento')).toBe(false);

  await act(async () =>
    answer({ json: () => Promise.resolve({ ok: true, message: 'Fatura cobrada.', flash: {} }) }),
  );
  await waitFor(async () => expect(await waits('Cobrar no cartão agora')).toBe(false));
});
