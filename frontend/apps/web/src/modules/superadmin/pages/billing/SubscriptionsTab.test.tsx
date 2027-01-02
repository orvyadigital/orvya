import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { FeedbackProvider } from '@orvya/ui';
import { api } from '@/lib/api';
import { SubscriptionsTab } from './SubscriptionsTab';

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
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('reativar a assinatura de um plano que saiu do catálogo pede outro plano antes de confirmar', async () => {
  const canceled = {
    id: 's1',
    tenant: { id: 't1', name: 'Escritório Alfa' },
    plan: { code: 'OLD', name: 'Plano antigo' },
    cycle: 'MONTHLY',
    status: 'CANCELED',
    value: '100.00',
  };
  vi.spyOn(api, 'get').mockImplementation(
    async (path) =>
      (path === '/superadmin/subscriptions'
        ? { data: [canceled], page: 1, pageSize: 30, total: 1 }
        : [
            { id: 'p1', code: 'OLD', name: 'Plano antigo', isActive: false },
            { id: 'p2', code: 'NEW', name: 'Plano novo', isActive: true },
          ]) as never,
  );
  const quote = { value: '150.00', cycle: 'MONTHLY', dueDate: '2026-12-10', quoteToken: 'quote' };
  const post = vi.spyOn(api, 'post').mockResolvedValue(quote as never);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <FeedbackProvider>
        <MemoryRouter>
          <SubscriptionsTab />
        </MemoryRouter>
      </FeedbackProvider>
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Ações para Escritório Alfa' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Reativar' }));
  const dialog = within(await screen.findByRole('dialog', { name: 'Reativar assinatura?' }));
  await dialog.findByRole('option', { name: 'Plano novo' });
  const confirm = dialog.getByRole('button', { name: 'Reativar' });
  const plan = dialog.getByRole<HTMLSelectElement>('combobox', { name: 'Plano' });
  expect(plan.value).toBe('');
  expect(confirm.hasAttribute('disabled')).toBe(true);
  fireEvent.change(plan, { target: { value: 'NEW' } });
  await dialog.findByText(/150,00 por mês/);
  fireEvent.click(confirm);
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith('/superadmin/subscriptions/s1/reactivate', {
      planCode: 'NEW',
      cycle: 'MONTHLY',
      quoteToken: 'quote',
    }),
  );
});
