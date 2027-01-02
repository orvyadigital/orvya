import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { FeedbackProvider } from '@orvya/ui';
import { api } from '@/lib/api';
import fixtures from '@/test/fixtures/superadmin.json';
import { DunningTab } from './DunningTab';
import { RulesTab } from './RulesTab';

vi.mock('@/lib/auth', () => ({
  useMe: () => ({
    user: { id: 'op', platformRole: 'SUPER_ADMIN', platformAreas: ['BILLING'], isPrimarySuperAdmin: true },
    memberships: [],
  }),
}));

const clients: QueryClient[] = [];
afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  vi.restoreAllMocks();
});

function show(element: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <FeedbackProvider>{element}</FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const policy = {
  enabled: true,
  reminderBeforeDueDays: [],
  overdueNoticeDays: [1, 5],
  suspendAfterDays: 15,
  cancelAfterDays: 60,
  notifyAllAdmins: true,
  skipComplimentary: true,
};

it('as regras aceitam até três avisos, todos antes da suspensão', async () => {
  vi.spyOn(api, 'get').mockImplementation(async (url) =>
    url === '/superadmin/dunning/policy' ? (policy as never) : (fixtures.settings as never),
  );
  const put = vi.spyOn(api, 'put').mockResolvedValue({} as never);
  show(<RulesTab />);
  fireEvent.click(await screen.findByRole('button', { name: 'Adicionar aviso' }));
  expect(screen.queryByRole('button', { name: 'Adicionar aviso' })).toBeNull();
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Avisar após o vencimento 3' }), {
    target: { value: '20' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Salvar regras' }));
  expect(await screen.findByText('Os avisos precisam sair antes da suspensão.')).toBeTruthy();
  expect(put).not.toHaveBeenCalled();
});

it('multa, juros e valor mínimo pedem um número antes de salvar', async () => {
  const value = {
    firstDueDays: 1,
    minProrationValue: 5,
    fine: 2,
    interest: 1,
    sendInvoiceEmails: true,
    asaasNotifyPayer: false,
  };
  vi.spyOn(api, 'get').mockImplementation(async (url) =>
    url === '/superadmin/dunning/policy'
      ? (policy as never)
      : ({ 'billing.general': { ...fixtures.settings['billing.general'], value } } as never),
  );
  const put = vi.spyOn(api, 'put').mockResolvedValue({} as never);
  show(<RulesTab />);
  const fine = await screen.findByLabelText('Multa por atraso (%)');
  const interest = screen.getByLabelText('Juros ao mês (%)');
  const proration = screen.getByLabelText('Valor mínimo da cobrança proporcional');
  fireEvent.change(fine, { target: { value: '2%' } });
  fireEvent.change(interest, { target: { value: '' } });
  fireEvent.change(proration, { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
  expect(await screen.findByText('Digite só o número, sem letras nem símbolos.')).toBeTruthy();
  expect(screen.getByText('Informe um número.')).toBeTruthy();
  expect(screen.getByText('Informe o valor.')).toBeTruthy();
  expect(put).not.toHaveBeenCalled();
  fireEvent.change(fine, { target: { value: '2,5' } });
  fireEvent.change(interest, { target: { value: '0' } });
  fireEvent.change(proration, { target: { value: '500' } });
  expect(screen.queryByText('Informe um número.')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
  await waitFor(() =>
    expect(put).toHaveBeenCalledWith('/superadmin/settings/billing.general', {
      value: { minProrationValue: 5, fine: 2.5, interest: 0 },
    }),
  );
});

it('a inadimplência escreve um dia no singular', async () => {
  vi.spyOn(api, 'get').mockImplementation(async (url) =>
    url === '/superadmin/dunning'
      ? ({
          data: [
            {
              tenant: { id: 't', name: 'Silva Advocacia', status: 'PAST_DUE' },
              plan: { code: 'PROFISSIONAL' },
              subscriptionId: 's',
              overdueValue: '219.00',
              oldestDueDate: '2026-12-20T00:00:00.000Z',
              daysOverdue: 1,
              stage: 1,
              stageLabel: 'Aviso 1',
              nextAction: 'Suspensão em 14 dias',
              pausedUntil: null,
              lastContactAt: null,
            },
          ],
          page: 1,
          pageSize: 30,
          total: 1,
        } as never)
      : ([] as never),
  );
  show(<DunningTab />);
  expect(await screen.findByText('20/12/2026 (1 dia)')).toBeTruthy();
});
