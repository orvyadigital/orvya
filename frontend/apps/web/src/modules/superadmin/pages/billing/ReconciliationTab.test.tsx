import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { FeedbackProvider } from '@orvya/ui';
import { api } from '@/lib/api';
import { ReconciliationTab } from './ReconciliationTab';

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

const run = (extra: object) => ({
  id: 'run',
  scope: 'TENANTS',
  status: 'DONE',
  startedAt: '2026-12-22T06:30:00.000Z',
  finishedAt: '2026-12-22T06:31:00.000Z',
  totals: { checked: 1, divergences: 1, autoFixed: 1, open: 0, skipped: 3 },
  error: null,
  ...extra,
});

const item = (extra: object) => ({
  id: 'item',
  runId: 'run',
  scope: 'PLATFORM',
  type: 'SUBSCRIPTION_MISMATCH',
  asaasPaymentId: null,
  localRef: 'c1',
  tenant: null,
  localSnapshot: null,
  remoteSnapshot: null,
  status: 'OPEN',
  note: null,
  resolvedAt: null,
  createdAt: '2026-12-22T06:31:00.000Z',
  ...extra,
});

function open(rows: object[], url = '/') {
  vi.spyOn(api, 'get').mockResolvedValue({ data: rows, page: 1, pageSize: 30, total: rows.length } as never);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        <FeedbackProvider>
          <ReconciliationTab />
        </FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function show(result: object) {
  vi.spyOn(api, 'post').mockResolvedValue(result as never);
  open([result]);
  fireEvent.click(screen.getByRole('button', { name: 'Conferir agora' }));
}

it('a conferência diz quantas cobranças avulsas ficaram fora', async () => {
  show(run({}));
  expect(screen.getByText(/As cobranças avulsas e os carnês dos escritórios ficam fora/)).toBeTruthy();
  expect(
    await screen.findByText('Conferência concluída: 1 verificada, 1 corrigida, 3 avulsas fora.'),
  ).toBeTruthy();
});

it('conta que não respondeu não termina em verde', async () => {
  const error =
    '1 conta não foi conferida, porque a consulta ao provedor falhou: Conta padrão (Silva Advocacia).';
  show(run({ status: 'DONE_WITH_ERRORS', error }));
  expect(await screen.findByText(/nem todas as contas responderam/)).toBeTruthy();
  expect(await screen.findByText('Concluída com falhas')).toBeTruthy();
  expect(screen.getByText(error)).toBeTruthy();
});

it('com outra conferência iniciada, o aviso da primeira para de girar e diz onde ver o resultado', async () => {
  const runs = ['PLATFORM', 'TENANTS'].map((scope) =>
    run({ id: scope, scope, status: 'RUNNING', finishedAt: null, totals: null }),
  );
  open(runs);
  vi.spyOn(api, 'post').mockImplementation(
    async (_url, body) => runs.find((r) => r.scope === (body as { scope: string }).scope) as never,
  );
  const start = () => fireEvent.click(screen.getByRole('button', { name: 'Conferir agora' }));
  start();
  await screen.findByText('Conferindo com os provedores…');
  fireEvent.change(screen.getByRole('combobox', { name: 'O que conferir' }), {
    target: { value: 'TENANTS' },
  });
  start();
  expect(await screen.findByText(/^Conferência em andamento\. Acompanhe/)).toBeTruthy();
  expect(screen.getAllByText('Conferindo com os provedores…')).toHaveLength(1);
});

it('a divergência mostra o ciclo e a remoção, com os nomes da tela e o que difere em destaque', async () => {
  const sub = { status: 'PAST_DUE', value: '119.00', cycle: 'MONTHLY' };
  const invoice = { status: 'CHARGEBACK_REQUESTED', value: '119.00', dueDate: '2027-01-05' };
  open(
    [
      item({
        id: 'ciclo',
        localSnapshot: sub,
        remoteSnapshot: { ...sub, status: 'ACTIVE', cycle: 'QUARTERLY', deleted: false },
      }),
      item({
        id: 'removida',
        localSnapshot: sub,
        remoteSnapshot: { ...sub, status: 'ACTIVE', deleted: true },
      }),
      item({
        id: 'disputa',
        type: 'STATUS_MISMATCH',
        localSnapshot: invoice,
        remoteSnapshot: { ...invoice, status: 'CHARGEBACK_DISPUTE', deleted: false },
      }),
    ],
    '/?section=items',
  );
  await screen.findByText('Removida no provedor');
  const table = screen.getByRole('table');
  expect([...table.querySelectorAll('strong')].map((el) => el.textContent)).toEqual([
    'Mensal',
    'Trimestral',
    'Removida no provedor',
    'Chargeback',
    'Disputa de chargeback',
  ]);
  const text = table.textContent?.replace(/\u00a0/g, ' ');
  expect(text).toContain('Situação: InadimplenteValor: R$ 119,00Ciclo: Mensal');
  expect(text).toContain('Situação: Disputa de chargebackValor: R$ 119,00Vencimento: 05/01/2027');
});

it('o motivo de ignorar começa em branco em cada divergência', async () => {
  open([item({ id: 'a' }), item({ id: 'b' })], '/?section=items');
  const ignore = async (index: number) => {
    fireEvent.click((await screen.findAllByRole('button', { name: 'Ignorar' }))[index]);
    return screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Motivo' });
  };
  fireEvent.change(await ignore(0), { target: { value: 'Pago em dinheiro' } });
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Descartar alterações' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect((await ignore(1)).value).toBe('');
});

it('o link abre a página do registro, e "Aplicar" só aparece onde o servidor aplica', async () => {
  const charge = { type: 'STATUS_MISMATCH', asaasPaymentId: 'pay', remoteSnapshot: { status: 'RECEIVED' } };
  const tenant = { id: 't1', name: 'Silva' };
  open(
    [
      item({ id: 'a', localRef: 'cfatura', ...charge }),
      item({ id: 'b', localRef: 'cassinatura', tenant, remoteSnapshot: { status: 'INACTIVE' } }),
      item({ id: 'c', localRef: 'clancamento', ...charge, scope: 'TENANTS' }),
      item({ id: 'd', localRef: 'cdesconhecida', ...charge, type: 'UNKNOWN_STATUS' }),
    ],
    '/?section=items',
  );
  await screen.findByText('cfatura');
  const rows = screen.getAllByRole('row').slice(1);
  const refs = ['cfatura', 'cassinatura', 'clancamento', 'cdesconhecida'];
  expect(refs.map((ref) => screen.getByText(ref).getAttribute('href'))).toEqual([
    '/superadmin/billing/invoices/cfatura',
    '/superadmin/accounts/offices/t1?tab=billing',
    null,
    '/superadmin/billing/invoices/cdesconhecida',
  ]);
  const apply = { name: 'Aplicar dados do provedor' };
  expect(rows.map((row) => !!within(row).queryByRole('button', apply))).toEqual([true, false, true, false]);
});
