import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { FeedbackProvider } from '@orvya/ui';
import type { ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { AdminLayout } from './AdminLayout';
import SettingsHome from './SettingsHome';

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
  localStorage.clear();
  vi.restoreAllMocks();
});

function open(path: string, page: ReactNode = <p>Conteúdo</p>) {
  vi.spyOn(api, 'get').mockResolvedValue({} as never);
  const Address = () => {
    const { pathname, hash } = useLocation();
    return <output>{pathname + hash}</output>;
  };
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <FeedbackProvider>
        <MemoryRouter initialEntries={[path]}>
          <AdminLayout>{page}</AdminLayout>
          <Address />
        </MemoryRouter>
      </FeedbackProvider>
    </QueryClientProvider>,
  );
}
const menu = () => within(screen.getByRole('navigation', { name: 'Seções das configurações' }));

it('o menu abre o grupo da página, marca o item, e abrir outro grupo recolhe o que estava aberto', () => {
  open('/app/config/office');
  expect(menu().getByRole('link', { name: 'Início' }).getAttribute('href')).toBe('/app/config');
  expect(menu().getByRole('link', { name: 'Geral' }).getAttribute('aria-current')).toBe('page');
  expect(screen.getByRole('heading', { level: 1, name: 'Geral' })).toBeTruthy();
  const group = menu().getByRole('button', { name: 'Financeiro' });
  expect(group.getAttribute('aria-expanded')).toBe('false');
  expect(menu().queryByRole('link', { name: 'Centros de custo' })).toBeNull();
  fireEvent.click(group);
  expect(group.getAttribute('aria-expanded')).toBe('true');
  expect(menu().getByRole('link', { name: 'Centros de custo' }).getAttribute('href')).toBe(
    '/app/config/finance/cost-centers',
  );
  expect(menu().queryByRole('link', { name: 'Geral' })).toBeNull();
  fireEvent.click(group);
  expect(group.getAttribute('aria-expanded')).toBe('false');
});

it('o botão do cabeçalho recolhe o menu e o mostra de novo', () => {
  open('/app/config/office');
  fireEvent.click(screen.getByRole('button', { name: 'Recolher o menu' }));
  expect(screen.queryByRole('navigation')).toBeNull();
  expect(screen.getByText('Conteúdo')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Mostrar o menu' }));
  expect(screen.getByRole('navigation', { name: 'Seções das configurações' })).toBeTruthy();
});

it('a pesquisa do Início acha a configuração sem acento e leva direto à seção', () => {
  open('/app/config', <SettingsHome />);
  const search = screen.getByRole('searchbox', { name: 'Pesquisar configurações' });
  fireEvent.change(search, { target: { value: 'fuso horario' } });
  expect(screen.getByRole('link', { name: /^Fuso horário/ })).toBeTruthy();
  fireEvent.change(search, { target: { value: 'cobrancas' } });
  expect(
    within(screen.getByRole('list', { name: 'Configurações encontradas' }))
      .getAllByRole('link')
      .map((link) => link.getAttribute('href')),
  ).toEqual(expect.arrayContaining(['/app/integrations/asaas', '/app/integrations/efi']));
  fireEvent.change(search, { target: { value: 'limpar os dados' } });
  fireEvent.keyDown(search, { key: 'Enter' });
  expect(screen.getByText('/app/config/office#perigo')).toBeTruthy();
  fireEvent.change(search, { target: { value: 'xyz' } });
  expect(screen.getByText('Nenhuma configuração encontrada.')).toBeTruthy();
});

it('quem não administra o escritório vê só o que pode mudar', () => {
  access.admin = false;
  open('/app/profile/identification');
  expect(menu().getByRole('link', { name: 'Meu perfil' }).getAttribute('aria-current')).toBe('page');
  expect(menu().queryByRole('button', { name: 'Escritório' })).toBeNull();
  // A pesquisa fica só no Início, e não no menu.
  expect(screen.queryByRole('searchbox')).toBeNull();
  cleanup();
  open('/app/config', <SettingsHome />);
  fireEvent.change(screen.getByRole('searchbox', { name: 'Pesquisar configurações' }), {
    target: { value: 'logotipo' },
  });
  expect(screen.getByText('Nenhuma configuração encontrada.')).toBeTruthy();
  cleanup();
  // Nas páginas de outros módulos, só o conteúdo.
  open('/app/workflows');
  expect(screen.getByText('Conteúdo')).toBeTruthy();
  expect(screen.queryByRole('navigation')).toBeNull();
});
