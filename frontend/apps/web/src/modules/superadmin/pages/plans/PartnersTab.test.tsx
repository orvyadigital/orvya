import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FeedbackProvider } from '@orvya/ui';
import { api, ApiError } from '@/lib/api';
import fixtures from '@/test/fixtures/superadmin.json';
import { PartnersTab } from './PartnersTab';
import PlansPage from './PlansPage';

const me = vi.hoisted(() => ({ current: null as unknown }));
vi.mock('@/lib/auth', () => ({ useMe: () => me.current }));

const clients: QueryClient[] = [];
function Location() {
  return <output aria-label="Endereço">{useLocation().search}</output>;
}

beforeEach(() => {
  me.current = fixtures.me;
  vi.spyOn(api, 'get').mockResolvedValue({ items: [] } as never);
});
afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  vi.restoreAllMocks();
});

it('o convênio começado pergunta antes de fechar, e salvo fecha direto', async () => {
  const post = vi.spyOn(api, 'post').mockResolvedValue({} as never);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/superadmin/plans?tab=partners&new=partner']}>
        <FeedbackProvider>
          <PartnersTab />
          <Location />
        </FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const dialog = await screen.findByRole('dialog', { name: 'Novo convênio' });
  const conditions = () =>
    screen.getByRole('textbox', { name: 'Condições do convênio' }) as HTMLTextAreaElement;
  fireEvent.change(conditions(), { target: { value: '20% no primeiro ano' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
  fireEvent.click(
    within(await screen.findByRole('dialog', { name: 'Descartar alterações?' })).getByRole('button', {
      name: 'Continuar editando',
    }),
  );
  await screen.findByRole('dialog', { name: 'Novo convênio' });
  expect(conditions().value).toBe('20% no primeiro ano');
  expect(screen.getByLabelText('Endereço').textContent).toContain('new=partner');

  fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(post).toHaveBeenCalledWith(
    '/superadmin/partners',
    expect.objectContaining({ conditions: '20% no primeiro ano' }),
  );
  expect(screen.getByLabelText('Endereço').textContent).not.toContain('new=partner');
});

it('a recusa do servidor aparece no campo do convênio, e some ao corrigir', async () => {
  const message = 'Cupom não encontrado.';
  vi.spyOn(api, 'post').mockRejectedValue(
    new ApiError(422, 'VALIDATION_ERROR', 'Revise os campos indicados', {
      fieldErrors: [{ path: 'couponCode', message }],
    }),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/superadmin/plans?tab=partners&new=partner']}>
        <FeedbackProvider>
          <PartnersTab />
        </FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const coupon = await screen.findByRole('textbox', { name: 'Cupom' });
  fireEvent.change(coupon, { target: { value: 'CAA20' } });
  fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
  expect(await screen.findByText(message)).toBeTruthy();
  expect(coupon.getAttribute('aria-invalid')).toBe('true');
  fireEvent.change(coupon, { target: { value: 'CAA25' } });
  await waitFor(() => expect(screen.queryByText(message)).toBeNull());
});

it('sem a área Clientes, os convênios não aparecem nem abrem pelo endereço', async () => {
  me.current = {
    ...fixtures.me,
    user: { ...fixtures.me.user, platformAreas: ['BILLING'], isPrimarySuperAdmin: false },
  };
  vi.mocked(api.get).mockImplementation(
    async (path) => (path === '/superadmin/plans' ? [] : { data: [], total: 0 }) as never,
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/superadmin/plans?tab=partners']}>
        <FeedbackProvider>
          <PlansPage />
        </FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect((await screen.findByRole('tab', { name: 'Planos' })).getAttribute('aria-selected')).toBe('true');
  expect(screen.queryByRole('tab', { name: 'Convênios' })).toBeNull();
  expect(vi.mocked(api.get).mock.calls.map(([path]) => path)).not.toContain('/superadmin/partners');
});
