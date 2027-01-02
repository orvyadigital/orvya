import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { FeedbackProvider } from '@orvya/ui';
import { api } from '@/lib/api';
import OfficeDetailPage from '../pages/accounts/OfficeDetailPage';
import { TenantActionModal, type TenantDetail } from './TenantActionModal';

vi.mock('@/lib/auth', () => ({
  useMe: () => ({
    user: {
      id: 'op',
      platformRole: 'SUPER_ADMIN',
      platformAreas: ['BILLING', 'CLIENTS'],
      isPrimarySuperAdmin: true,
    },
    memberships: [],
  }),
}));

const clients: QueryClient[] = [];
afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  vi.restoreAllMocks();
});

const office = (status: string, subscription: Partial<NonNullable<TenantDetail['subscription']>>) =>
  ({
    id: 'office',
    name: 'Silva Advocacia',
    status,
    createdAt: '2026-01-05T12:00:00.000Z',
    activeMembers: 1,
    usage: {},
    limits: {},
    limitSources: {},
    recentAudit: [],
    subscription: {
      id: 'sub',
      cycle: 'MONTHLY',
      isComplimentary: false,
      cancelAt: null,
      plan: { id: 'p', code: 'PROFISSIONAL', name: 'Escritório' },
      ...subscription,
    },
  }) as unknown as TenantDetail;

function show(element: React.ReactElement, path = '/') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <FeedbackProvider>
        <MemoryRouter initialEntries={[path]}>{element}</MemoryRouter>
      </FeedbackProvider>
    </QueryClientProvider>,
  );
}

it('reativar o cancelado mostra quanto vai cobrar antes de confirmar', async () => {
  vi.spyOn(api, 'get').mockResolvedValue([
    { code: 'PROFISSIONAL', name: 'Escritório', isActive: true },
  ] as never);
  // Por mês, o preço contratado antes; por ano, o de tabela.
  const post = vi.spyOn(api, 'post').mockImplementation(async (_url, body: any) => {
    const value = body.cycle === 'YEARLY' ? '1142.40' : '79.00';
    return { value, cycle: body.cycle, dueDate: '2027-01-09', quoteToken: `t-${body.cycle}` } as never;
  });
  show(
    <TenantActionModal
      t={office('CANCELED', { status: 'CANCELED' })}
      modal="reactivate"
      onClose={vi.fn()}
    />,
  );
  await screen.findByText(/79,00 por mês/);
  expect(screen.getByText('09/01/2027')).toBeTruthy();
  fireEvent.click(screen.getByRole('radio', { name: 'Anual' }));
  const confirm = screen.getByRole<HTMLButtonElement>('button', { name: 'Reativar' });
  expect(confirm.disabled).toBe(true);
  await screen.findByText(/1\.142,40 por ano/);
  fireEvent.click(confirm);
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith('/superadmin/tenants/office/reactivate', {
      graceDays: 7,
      planCode: 'PROFISSIONAL',
      cycle: 'YEARLY',
      quoteToken: 't-YEARLY',
    }),
  );
});

it('reativar diz o que acontece com o teste grátis, a fatura e o cancelamento agendado', () => {
  vi.spyOn(api, 'get').mockResolvedValue([] as never);
  const text = (t: TenantDetail) => {
    show(<TenantActionModal t={t} modal="reactivate" onClose={vi.fn()} />);
    const content = within(screen.getByRole('dialog')).getByText(/escritório/, { selector: 'p' }).textContent;
    cleanup();
    return content;
  };
  expect(text(office('SUSPENDED', { status: 'TRIAL' }))).toContain(
    'volta ao teste grátis com o prazo que já tinha',
  );
  expect(text(office('CANCELED', { status: 'CANCELED' }))).toContain(
    'Uma nova fatura do plano escolhido é emitida',
  );
  show(
    <TenantActionModal
      t={office('SUSPENDED', { status: 'ACTIVE', cancelAt: '2027-02-10T00:00:00.000Z' })}
      modal="reactivate"
      onClose={vi.fn()}
    />,
  );
  expect(screen.getByText(/O cancelamento agendado para 10\/02\/2027 continua valendo/)).toBeTruthy();
});

it('reativar pede a carência de 0 a 60 dias e não toma o campo em branco por zero', () => {
  show(
    <TenantActionModal
      t={office('SUSPENDED', { status: 'PAST_DUE' })}
      modal="reactivate"
      onClose={vi.fn()}
    />,
  );
  const confirm = screen.getByRole<HTMLButtonElement>('button', { name: 'Reativar' });
  for (const [value, blocked] of [
    ['', true],
    ['61', true],
    ['0', false],
  ] as const) {
    fireEvent.change(screen.getByLabelText('Carência (dias)'), { target: { value } });
    expect(confirm.disabled).toBe(blocked);
  }
});

it('o escritório cancelado pode receber a contratação de novo', async () => {
  vi.spyOn(api, 'get').mockImplementation(async (url) =>
    url === '/superadmin/tenants/office'
      ? (office('CANCELED', { status: 'CANCELED' }) as never)
      : ({ data: [], page: 1, pageSize: 30, total: 0 } as never),
  );
  show(
    <Routes>
      <Route path="/superadmin/accounts/offices/:id" element={<OfficeDetailPage />} />
    </Routes>,
    '/superadmin/accounts/offices/office',
  );
  expect(await screen.findByRole('button', { name: 'Enviar contratação' })).toBeTruthy();
});
