import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { FeedbackProvider } from '@orvya/ui';
import { api } from '@/lib/api';
import { OfficesTab, type OfficeRow } from './OfficesTab';

vi.mock('@/lib/auth', () => ({
  useMe: () => ({
    user: {
      id: 'op',
      platformRole: 'SUPER_ADMIN',
      platformAreas: ['CLIENTS', 'BILLING'],
      isPrimarySuperAdmin: true,
    },
    memberships: [],
  }),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const office = (id: string, name: string, status: string): OfficeRow => ({
  id,
  name,
  slug: id,
  document: null,
  owner: null,
  plan: null,
  status,
  suspendedReason: null,
  subscriptionStatus: null,
  trialEndsAt: null,
  currentPeriodEnd: null,
  usage: { users: 1, maxUsers: 3, storageUsedBytes: 0 },
  mrr: '0.00',
  deletedAt: null,
  purgeScheduledAt: null,
  createdAt: '2026-11-01T12:00:00Z',
});

/** A lista com uma página de escritórios por item de `pages`. */
function open(...pages: OfficeRow[][]) {
  vi.spyOn(api, 'get').mockImplementation(async (url, query) => {
    if (url !== '/superadmin/tenants') return [] as never;
    const page = Number(query?.page);
    return { data: pages[page - 1], page, pageSize: 30, total: 30 * pages.length } as never;
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <FeedbackProvider>
          <OfficesTab onCreate={() => {}} />
        </FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const pick = async (name: string) =>
  fireEvent.click(await screen.findByRole('checkbox', { name: `Selecionar ${name}` }));
const extend = () => screen.getByRole('button', { name: 'Estender teste grátis' });

it('estender o teste em lote continua disponível ao mudar de página', async () => {
  open([office('a', 'Silva Advogados', 'TRIAL')], [office('b', 'Souza Advocacia', 'ACTIVE')]);
  await pick('Silva Advogados');
  expect(extend()).toHaveProperty('disabled', false);
  fireEvent.click(screen.getByRole('button', { name: 'Próxima página' }));
  await screen.findByText('Souza Advocacia');
  expect(screen.getByText('1 selecionado')).toBeTruthy();
  expect(extend()).toHaveProperty('disabled', false);
});

it('sem nenhum selecionado em teste grátis, não há teste a estender', async () => {
  open([office('b', 'Souza Advocacia', 'ACTIVE')]);
  await pick('Souza Advocacia');
  expect(extend()).toHaveProperty('disabled', true);
});

it('na ação em lote, quem falhou aparece com o motivo e continua selecionado', async () => {
  const names = ['Silva Advogados', 'Souza Advocacia', 'Lima Advogados'];
  open(names.map((name) => office(name, name, 'SUSPENDED')));
  const error = 'Informe os dados de cobrança do escritório.';
  vi.spyOn(api, 'post').mockResolvedValue({
    ok: 1,
    failed: 2,
    results: names.map((name, i) => ({ id: name, name, ok: !i, error: i ? error : undefined })),
  });
  for (const name of names) await pick(name);
  fireEvent.click(screen.getByRole('button', { name: 'Reativar' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Reativar 3 escritórios' }));
  expect(await screen.findByText('1 atualizado e 2 com falha, ainda selecionados.')).toBeTruthy();
  expect(screen.getByText(`Souza Advocacia e Lima Advogados: ${error}`)).toBeTruthy();
  expect(await screen.findByText('2 selecionados')).toBeTruthy();
  const checked = (name: string) =>
    screen.getByRole('checkbox', { name: `Selecionar ${name}` }).getAttribute('aria-checked');
  expect(names.map(checked)).toEqual(['false', 'true', 'true']);
});
