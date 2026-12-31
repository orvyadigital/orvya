import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { FeedbackProvider } from '@orvya/ui';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { AdminLayout } from './AdminLayout';
import type { AdminTabKey } from './adminTabs';

const access = vi.hoisted(() => ({ admin: true }));
vi.mock('@/lib/auth', async (original) => ({
  ...(await original<typeof import('@/lib/auth')>()),
  useMe: () => ({ user: { id: 'u1', name: 'Pessoa Teste' }, features: {}, plan: null }),
  usePerms: () => ({
    can: () => access.admin,
    feature: () => true,
    planFeature: () => true,
    readOnly: false,
  }),
}));
afterEach(() => {
  cleanup();
  access.admin = true;
  vi.restoreAllMocks();
});

function open(active: AdminTabKey) {
  vi.spyOn(api, 'get').mockResolvedValue({} as never);
  const Address = () => {
    const { pathname, hash } = useLocation();
    return <output>{pathname + hash}</output>;
  };
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <FeedbackProvider>
        <MemoryRouter initialEntries={['/app/config/office']}>
          <AdminLayout active={active}>
            <p>Conteúdo</p>
          </AdminLayout>
          <Address />
        </MemoryRouter>
      </FeedbackProvider>
    </QueryClientProvider>,
  );
}

it('o menu separa as preferências da pessoa das configurações do escritório', () => {
  open('office');
  const nav = screen.getByRole('navigation', { name: 'Seções das configurações' });
  const mine = within(nav).getByRole('list', { name: 'Suas preferências' });
  expect(
    within(mine)
      .getAllByRole('link')
      .map((link) => link.textContent),
  ).toEqual(['Meu perfil', 'Notificações']);
  expect(within(nav).getByRole('list', { name: 'Conta' })).toBeTruthy();
  expect(within(nav).getByRole('link', { name: 'Escritório' }).getAttribute('aria-current')).toBe('page');
  expect(screen.getByRole('heading', { name: 'Escritório' })).toBeTruthy();
});

it('a pesquisa acha a configuração sem acento e leva direto à seção', () => {
  open('teams');
  const search = screen.getByRole('searchbox', { name: 'Pesquisar configurações' });
  fireEvent.change(search, { target: { value: 'fuso horario' } });
  expect(screen.getByRole('link', { name: /Fuso horário/ })).toBeTruthy();
  fireEvent.keyDown(search, { key: 'Enter' });
  expect(screen.getByText('/app/profile/calendar#fuso')).toBeTruthy();
  fireEvent.change(search, { target: { value: 'xyz' } });
  expect(screen.getByText('Nenhuma configuração encontrada.')).toBeTruthy();
});

it('quem não administra o escritório vê só as próprias preferências', () => {
  access.admin = false;
  open('profile');
  const nav = screen.getByRole('navigation', { name: 'Seções das configurações' });
  expect(within(nav).getAllByRole('link')).toHaveLength(2);
  fireEvent.change(screen.getByRole('searchbox', { name: 'Pesquisar configurações' }), {
    target: { value: 'logotipo' },
  });
  expect(screen.getByText('Nenhuma configuração encontrada.')).toBeTruthy();
  cleanup();
  // Nas páginas de outros módulos, só o conteúdo.
  open('workflows');
  expect(screen.getByText('Conteúdo')).toBeTruthy();
  expect(screen.queryByRole('navigation')).toBeNull();
});
