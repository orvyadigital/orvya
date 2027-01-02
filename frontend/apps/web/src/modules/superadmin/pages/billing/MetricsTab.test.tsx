import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { FeedbackProvider } from '@orvya/ui';
import { api } from '@/lib/api';
import { MetricsTab } from './MetricsTab';

vi.mock('@/lib/auth', () => ({
  useMe: () => ({
    user: {
      id: 'operator',
      platformRole: 'SUPER_ADMIN',
      platformAreas: ['BILLING'],
      isPrimarySuperAdmin: false,
    },
    memberships: [],
  }),
}));
// O jsdom não desenha o gráfico; basta a config, de onde a legenda tira os nomes.
vi.mock('@orvya/ui/shadcn/chart', async (original) => ({
  ...(await original<object>()),
  ChartContainer: ({ config }: { config: Record<string, { label: string }> }) => (
    <ul>
      {Object.entries(config).map(([key, item]) => (
        <li key={key}>{item.label}</li>
      ))}
    </ul>
  ),
}));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const METRICS = {
  current: {
    mrr: '119.00',
    arr: '1428.00',
    arpa: '119.00',
    payingTenants: 1,
    complimentaryCount: 0,
    complimentaryValue: '0.00',
    churnLogosPct: 0,
    churnRevenuePct: 0,
    delinquencyPct: 0,
    overdueValue: '0.00',
    receivedValue: '119.00',
  },
  series: [
    {
      month: '2026-12',
      mrr: 119,
      newMrr: 0,
      expansionMrr: 0,
      contractionMrr: 0,
      churnedMrr: 0,
      received: 119,
      overdue: 0,
      payingTenants: 1,
      byPlan: { ESSENCIAL: { mrr: 119, received: 119, count: 1 } },
    },
  ],
};

it('a receita por plano traz o nome do catálogo, não o código', async () => {
  vi.spyOn(api, 'get').mockImplementation(
    async (url) =>
      (url === '/superadmin/options/plans'
        ? [{ id: 'p1', code: 'ESSENCIAL', name: 'Plano de teste', isActive: true }]
        : METRICS) as never,
  );
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <FeedbackProvider>
        <MemoryRouter>
          <MetricsTab />
        </MemoryRouter>
      </FeedbackProvider>
    </QueryClientProvider>,
  );
  expect(await screen.findByText('Plano de teste')).toBeTruthy();
  expect(screen.queryByText('ESSENCIAL')).toBeNull();
});
