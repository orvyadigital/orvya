import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FeedbackProvider } from '@orvya/ui';
import { api } from '@/lib/api';
import fixtures from '@/test/fixtures/superadmin.json';
import { PartnersTab } from './PartnersTab';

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
