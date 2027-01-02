import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { FeedbackProvider } from '@orvya/ui';
import { api } from '@/lib/api';
import { SubscriptionsTab } from '../pages/billing/SubscriptionsTab';
import InvoiceDetailPage from '../pages/InvoiceDetailPage';
import { ChangePlanModal } from './ChangePlanModal';
import { CancelSubscriptionModal } from './CancelSubscriptionModal';

const auth = vi.hoisted(() => ({ areas: ['BILLING'] }));
vi.mock('@/lib/auth', () => ({
  useMe: () => ({
    user: { id: 'operator', platformRole: 'SUPER_ADMIN', platformAreas: auth.areas },
    memberships: [],
  }),
}));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
function mount(
  element: React.ReactNode,
  path = '/superadmin/billing?tab=subscriptions',
  route = '/superadmin/billing',
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <FeedbackProvider>
          <Routes>
            <Route path={route} element={element} />
          </Routes>
        </FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return client;
}
const plan = {
  id: 'p2',
  code: 'NEW',
  name: 'Plano comercial',
  isActive: true,
  prices: [{ cycle: 'MONTHLY', value: '199.00' }],
};
const quote = {
  current: { planCode: 'OLD', planName: 'Atual', cycle: 'MONTHLY', price: '77.00' },
  next: { planCode: 'NEW', planName: 'Novo', cycle: 'MONTHLY', price: '77.00' },
  when: 'NEXT_RENEWAL',
  effectiveAt: '2026-12-03',
  renewalAt: '2026-12-03',
  prorationAmount: '0.00',
  quoteToken: 'a'.repeat(64),
  excess: [{ key: 'monitoredLawsuits', label: 'Processos monitorados', used: 10, max: 3 }],
};

it('F03/F09: acordo é preservado, tabela é uma escolha explícita e monitoramentos suspensos são antecipados', async () => {
  vi.spyOn(api, 'get').mockResolvedValue([plan]);
  const post = vi
    .spyOn(api, 'post')
    .mockImplementation(
      async (_path, body: any) =>
        ({ ...quote, next: { ...quote.next, price: body.customPrice ?? '199.00' } }) as never,
    );
  const client = mount(
    <ChangePlanModal
      endpoint="/superadmin/subscriptions/s1/change-plan"
      current={{ tenantId: 't1', planCode: 'NEW', cycle: 'MONTHLY', customPrice: '77.00' }}
      onClose={vi.fn()}
      onDone={vi.fn()}
    />,
  );
  await screen.findByText('Os mais antigos continuam ativos.', { exact: false });
  expect(screen.getByRole('radio', { name: 'Manter o acordo atual' }).getAttribute('aria-checked')).toBe(
    'true',
  );
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith(
      '/superadmin/subscriptions/s1/change-plan/preview',
      expect.objectContaining({ customPrice: '77.00' }),
    ),
  );
  expect(
    screen.getByText('7 monitoramentos ficarão suspensos: os mais recentes.', { exact: false }),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole('radio', { name: 'Usar o novo preço de tabela (remover acordo)' }));
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith(
      '/superadmin/subscriptions/s1/change-plan/preview',
      expect.objectContaining({ customPrice: null }),
    ),
  );
  client.clear();
});

it('o valor negociado não acompanha a mudança de ciclo, e volta com o ciclo dele', async () => {
  const both = {
    ...plan,
    prices: [
      { cycle: 'MONTHLY', value: '199.00' },
      { cycle: 'YEARLY', value: '1990.00' },
    ],
  };
  vi.spyOn(api, 'get').mockResolvedValue([both]);
  const post = vi.spyOn(api, 'post').mockImplementation(async (_path, body: any) => {
    const next = { ...quote.next, cycle: body.cycle, price: body.customPrice ?? '1990.00' };
    return { ...quote, excess: [], next } as never;
  });
  const client = mount(
    <ChangePlanModal
      endpoint="/superadmin/subscriptions/s1/change-plan"
      current={{ tenantId: 't1', planCode: 'NEW', cycle: 'MONTHLY', customPrice: '77.00' }}
      onClose={vi.fn()}
      onDone={vi.fn()}
    />,
  );
  const radio = (name: string) => screen.queryByRole('radio', { name });
  const sent = () => post.mock.calls.at(-1)?.[1] as { cycle: string; customPrice: string | null };
  await waitFor(() => expect(sent()).toMatchObject({ cycle: 'MONTHLY', customPrice: '77.00' }));

  fireEvent.click(radio('Anual')!);
  await waitFor(() => expect(sent()).toMatchObject({ cycle: 'YEARLY', customPrice: null }));
  expect(radio('Manter o acordo atual')).toBeNull();
  const table = radio('Usar o novo preço de tabela (remover acordo)')!;
  expect(table.getAttribute('aria-checked')).toBe('true');

  fireEvent.click(radio('Mensal')!);
  await waitFor(() => expect(radio('Manter o acordo atual')?.getAttribute('aria-checked')).toBe('true'));

  fireEvent.click(radio('Anual')!);
  fireEvent.click(radio('Definir outro valor negociado')!);
  const value = screen.getByLabelText<HTMLInputElement>('Valor negociado por ano');
  expect(value.value).toBe('');
  fireEvent.change(value, { target: { value: '1.500,00' } });
  await waitFor(() => expect(sent()).toMatchObject({ cycle: 'YEARLY', customPrice: '1500.00' }));
  const yearly = post.mock.calls.map(([, body]: any) => body).filter((body) => body.cycle === 'YEARLY');
  expect(yearly.some((body) => body.customPrice === '77.00')).toBe(false);
  client.clear();
});

it('o aviso da troca de plano diz o que valeu: na hora ou na data da renovação', async () => {
  vi.spyOn(api, 'get').mockResolvedValue([plan]);
  const result = { scheduled: false, effectiveAt: '2026-12-01T12:00:00.000Z', prorationInvoice: null };
  vi.spyOn(api, 'post').mockImplementation(
    async (path) => (path.endsWith('/preview') ? { ...quote, when: 'NOW_NO_CHARGE' } : result) as never,
  );
  const change = async (message: string) => {
    const client = mount(
      <ChangePlanModal
        endpoint="/superadmin/tenants/t1/change-plan"
        current={{ tenantId: 't1', planCode: 'NEW', cycle: 'MONTHLY', customPrice: null }}
        onClose={vi.fn()}
        onDone={vi.fn()}
      />,
    );
    await screen.findByText('Mudança com efeito imediato');
    const button = screen.getByRole('button', { name: 'Alterar plano' });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    fireEvent.click(button);
    await screen.findByText(message);
    client.clear();
    cleanup();
  };
  await change('Plano alterado.');
  Object.assign(result, { scheduled: true, effectiveAt: '2026-12-03T00:00:00.000Z' });
  await change('Mudança agendada para 03/12/2026.');
});

it('antes de confirmar, a troca de plano mostra a fatura em aberto que ela cancela', async () => {
  const canceledInvoices = [{ dueDate: '2026-12-10', value: '199.00', overdue: true }];
  vi.spyOn(api, 'get').mockResolvedValue([plan]);
  vi.spyOn(api, 'post').mockResolvedValue({ ...quote, when: 'NOW_PRORATA', canceledInvoices } as never);
  const client = mount(
    <ChangePlanModal
      endpoint="/superadmin/tenants/t1/change-plan"
      current={{ tenantId: 't1', planCode: 'NEW', cycle: 'MONTHLY', customPrice: null }}
      onClose={vi.fn()}
      onDone={vi.fn()}
    />,
  );
  await screen.findByText('Uma fatura em aberto será cancelada');
  expect(screen.getByText(/199,00, vencida em 10\/12\/2026\./)).toBeTruthy();
  client.clear();
});

it('conceder capacidade pela troca de plano faz a ficha do escritório reler os limites', async () => {
  vi.spyOn(api, 'get').mockResolvedValue([plan]);
  vi.spyOn(api, 'post').mockResolvedValue(quote as never);
  const put = vi.spyOn(api, 'put').mockResolvedValue({} as never);
  const client = mount(
    <ChangePlanModal
      endpoint="/superadmin/tenants/t1/change-plan"
      current={{ tenantId: 't1', planCode: 'NEW', cycle: 'MONTHLY', customPrice: '77.00' }}
      onClose={vi.fn()}
      onDone={vi.fn()}
    />,
  );
  client.setQueryData(['sa', 'tenant', 't1'], { customLimits: {} });
  fireEvent.click(await screen.findByRole('button', { name: 'Manter os 10 monitoramentos temporariamente' }));
  fireEvent.click(screen.getByRole('button', { name: 'Conceder capacidade temporária' }));
  await waitFor(() => expect(client.getQueryState(['sa', 'tenant', 't1'])?.isInvalidated).toBe(true));
  expect(put).toHaveBeenCalledWith('/superadmin/tenants/t1/limits', expect.anything());
  client.clear();
});

it('F07: conta somente de cobrança vê escritório como texto e não recebe ação para página bloqueada', async () => {
  const row = {
    id: 's1',
    tenant: { id: 't1', name: 'Escritório autorizado' },
    plan: { code: 'NEW', name: 'Comercial' },
    cycle: 'MONTHLY',
    status: 'ACTIVE',
    customPrice: '77.00',
    value: '77.00',
  };
  vi.spyOn(api, 'get').mockImplementation(
    async (path) =>
      (path === '/superadmin/subscriptions'
        ? { data: [row], page: 1, pageSize: 30, total: 1 }
        : [plan]) as never,
  );
  const client = mount(<SubscriptionsTab />);
  await screen.findByText('Escritório autorizado');
  expect(screen.queryByRole('link', { name: 'Escritório autorizado' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Ações para Escritório autorizado' }));
  expect(screen.queryByRole('menuitem', { name: 'Abrir escritório' })).toBeNull();
  client.clear();
});

it('F07/F11: cobrança sem confirmação oferece verificação e mantém o escritório como resumo autorizado', async () => {
  vi.spyOn(api, 'get').mockResolvedValue({
    invoice: {
      id: 'i1',
      tenant: { id: 't1', name: 'Escritório autorizado' },
      kind: 'MANUAL',
      status: 'PENDING',
      value: '50.00',
      dueDate: '2026-12-03',
      asaasPaymentId: null,
      failureReason: 'Aguardando confirmação do provedor.',
      issuanceStatus: 'VERIFYING',
    },
    subscription: null,
    timeline: [],
    mode: 'SIMULATED',
  });
  const client = mount(
    <InvoiceDetailPage />,
    '/superadmin/billing/invoices/i1',
    '/superadmin/billing/invoices/:id',
  );
  await screen.findByText('Aguardando confirmação do provedor.');
  expect(screen.queryByRole('link', { name: 'Escritório autorizado' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Verificar emissão' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Reenviar link' })).toBeNull();
  client.clear();
});

it('F12: confirmação usa o cancelamento agendado efetivamente retornado pela API', async () => {
  const done = vi.fn();
  vi.spyOn(api, 'post').mockResolvedValue({
    subscription: { status: 'ACTIVE', cancelAt: '2099-12-03T00:00:00.000Z' },
  });
  const client = mount(
    <CancelSubscriptionModal
      endpoint="/superadmin/tenants/t1/cancel"
      name="Escritório"
      periodEnd="2099-12-03T00:00:00.000Z"
      onClose={vi.fn()}
      onDone={done}
    />,
  );
  const dialog = screen.getByRole('dialog');
  expect(within(dialog).queryByLabelText(/senha/i)).toBeNull();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Agendar cancelamento' }));
  await screen.findByText('Cancelamento agendado para 03/12/2099.');
  expect(done).toHaveBeenCalledOnce();
  client.clear();
});

it('período já encerrado: avisa que cancela agora e deixa escolher o destino das faturas vencidas', async () => {
  const post = vi
    .spyOn(api, 'post')
    .mockResolvedValue({ subscription: { status: 'CANCELED', cancelAt: null } } as never);
  const client = mount(
    <CancelSubscriptionModal
      endpoint="/superadmin/tenants/t1/cancel"
      name="Escritório"
      periodEnd="2020-12-10T00:00:00.000Z"
      onClose={vi.fn()}
      onDone={vi.fn()}
    />,
  );
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.queryByRole('button', { name: 'Agendar cancelamento' })).toBeNull();
  expect(dialog.getByText(/O período terminou em 10\/12\/2020.*não dá para desfazer/)).toBeTruthy();
  expect(dialog.getByText(/As faturas já vencidas continuam em aberto/)).toBeTruthy();
  fireEvent.click(dialog.getByRole('radio', { name: 'Agora, cancelando as cobranças em aberto' }));
  expect(dialog.getByText(/As cobranças em aberto serão canceladas/)).toBeTruthy();
  fireEvent.click(dialog.getByRole('button', { name: 'Cancelar agora' }));
  await screen.findByText('Assinatura cancelada.');
  expect(post).toHaveBeenCalledWith(
    '/superadmin/tenants/t1/cancel',
    expect.objectContaining({ when: 'NOW' }),
  );
  client.clear();
});
