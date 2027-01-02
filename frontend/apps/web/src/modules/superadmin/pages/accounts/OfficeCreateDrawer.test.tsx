import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { FeedbackProvider } from '@orvya/ui';
import { api } from '@/lib/api';
import { OfficeCreateDrawer } from './OfficeCreateDrawer';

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

const plan = (code: string, name: string) => ({
  id: code,
  code,
  name,
  isActive: true,
  prices: [{ cycle: 'MONTHLY', value: '119.00' }],
});

it('a janela reaberta volta com o plano do teste grátis escolhido', async () => {
  vi.spyOn(api, 'get').mockImplementation(async (url) => {
    if (url === '/superadmin/options/plans')
      return [plan('ESSENCIAL', 'Autônomo'), plan('PROFISSIONAL', 'Escritório')] as never;
    if (url === '/superadmin/options/evaluation-policy')
      return { trialPlanCode: 'PROFISSIONAL', trialDays: 14 } as never;
    return { mode: 'SIMULATED' } as never;
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const drawer = (open: boolean) => (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <FeedbackProvider>
          <OfficeCreateDrawer open={open} onClose={() => {}} />
        </FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
  const chosen = () => (screen.getByRole('combobox', { name: 'Plano' }) as HTMLSelectElement).value;
  const view = render(drawer(true));
  await waitFor(() => expect(chosen()).toBe('PROFISSIONAL'));
  view.rerender(drawer(false));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  view.rerender(drawer(true));
  await waitFor(() => expect(chosen()).toBe('PROFISSIONAL'));
});
