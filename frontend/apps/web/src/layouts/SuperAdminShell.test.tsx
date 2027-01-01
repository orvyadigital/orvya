import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FeedbackProvider, useToast } from '@orvya/ui';
import { PLATFORM_AREAS } from '@orvya/shared';
import { api } from '@/lib/api';
import { ODS_KEY } from '@/modules/superadmin/odsign/client';
import { SuperAdminShell } from './SuperAdminShell';

// O Repositório só aparece com `features.gitPanel` (o servidor publica a chave só em desenvolvimento).
const auth = vi.hoisted(() => ({
  areas: [] as string[],
  primary: false,
  memberships: [] as { tenantId: string }[],
  features: { gitPanel: true } as Record<string, boolean>,
}));
vi.mock('@/lib/auth', () => ({
  useMe: () => ({
    user: {
      id: 'actor',
      name: 'Administrador',
      email: 'admin@example.test',
      hasPhoto: false,
      platformRole: 'SUPER_ADMIN',
      platformAreas: auth.areas,
      isPrimarySuperAdmin: auth.primary,
    },
    tenant: null,
    memberships: auth.memberships,
    features: auth.features,
    appVersion: '2026.11.3',
  }),
  useSignOut: () => vi.fn(),
}));

const clients: QueryClient[] = [];
afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  vi.restoreAllMocks();
  auth.areas = [];
  auth.primary = false;
  auth.memberships = [];
  auth.features = { gitPanel: true };
});

function Location() {
  const location = useLocation();
  return (
    <output aria-label="Endereço">
      {location.pathname}
      {location.search}
    </output>
  );
}

function renderShell(path = '/superadmin/orvya', odsign?: { state: string; modules: string[]; version?: string }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  if (odsign) client.setQueryData([...ODS_KEY, 'connection'], odsign);
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <FeedbackProvider>
          <SuperAdminShell />
          <Location />
        </FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** Abre a lista suspensa do topo do menu, com os apps. */
async function openApps() {
  fireEvent.keyDown(menu().getByRole('button', { name: /^Trocar de app/ }), { key: 'Enter' });
  return within(await screen.findByRole('menu'));
}
// O menu lateral é a região "Menu do Console Admin" (marca, app, destinos e conta); a barra do topo fica fora dela.
const menu = () => within(screen.getByRole('complementary', { name: 'Menu do Console Admin' }));
const DESTINATIONS = [
  'Início',
  'Contas e usuários',
  'Aquisição',
  'Orvya IA',
  'Planos',
  'Cobranças',
  'Integrações',
  'Repositório',
  'Atividades',
  'Sistema',
  'Configurações',
];
const REMOVED = [
  'Atendimento',
  'E-mail',
  'Saúde do sistema',
  'Servidores',
  'Docker',
  'Terminal de comandos',
  'Banco de dados',
  'Alertas',
  'Suporte por IA',
  'Revisões por IA',
];

describe('menu do Console Admin', () => {
  it('mostra apenas as páginas da área liberada', () => {
    auth.areas = ['BILLING'];
    renderShell();
    const nav = menu();
    for (const name of ['Início', 'Planos', 'Cobranças'])
      expect(nav.getByRole('link', { name }), name).toBeTruthy();
    for (const name of [
      'Contas e usuários',
      'Aquisição',
      'Funcionalidades',
      'Integrações',
      'Repositório',
      'Equipe',
      'Atividades',
      'Sistema',
      'Configurações',
      ...REMOVED,
    ])
      expect(nav.queryByRole('link', { name }), name).toBeNull();
  });

  it('padrão mantém o menu completo mesmo com uma lista de áreas inconsistente', () => {
    auth.areas = ['CLIENTS'];
    auth.primary = true;
    renderShell();
    const nav = menu();
    // Só os destinos (a marca é texto); as páginas retiradas (servidores, terminal, banco, assistente) não voltam.
    expect(nav.getAllByRole('link')).toHaveLength(DESTINATIONS.length);
    for (const name of DESTINATIONS) expect(nav.getByRole('link', { name }), name).toBeTruthy();
    for (const name of REMOVED) expect(nav.queryByRole('link', { name }), name).toBeNull();
    // Os destinos vão em sequência, sem o nome dos grupos.
    for (const title of ['Clientes', 'Comercial', 'Plataforma'])
      expect(nav.queryByText(title), title).toBeNull();
  });

  it('destaca o destino nas páginas de detalhe da área', () => {
    auth.areas = [...PLATFORM_AREAS];
    renderShell('/superadmin/accounts/offices/abc');
    expect(menu().getByRole('link', { name: 'Contas e usuários' }).getAttribute('aria-current')).toBe('page');
    expect(menu().getByRole('link', { name: 'Início' }).getAttribute('aria-current')).toBeNull();
  });

  it('abre as páginas do destino num submenu, sozinho na área aberta, e mostra onde a pessoa está na trilha', () => {
    auth.areas = [...PLATFORM_AREAS];
    renderShell('/superadmin/plans?tab=coupons');
    const nav = menu();
    expect(nav.getByRole('link', { name: 'Cupons' }).getAttribute('aria-current')).toBe('page');
    // Cada página do submenu tem o próprio ícone.
    expect(nav.getByRole('link', { name: 'Cupons' }).querySelector('[data-symbol="tag"]')).toBeTruthy();
    expect(nav.queryByRole('link', { name: 'Faturas' })).toBeNull();
    fireEvent.click(nav.getByRole('button', { name: 'Páginas de Cobranças' }));
    expect(nav.getByRole('link', { name: 'Regras' }).getAttribute('href')).toBe(
      '/superadmin/billing?tab=rules',
    );
    const trail = within(screen.getByRole('navigation', { name: 'Trilha' }));
    expect(trail.getByRole('link', { name: 'Planos' })).toBeTruthy();
    expect(trail.getByText('Cupons').getAttribute('aria-current')).toBe('page');
  });

  it('recolhe o menu aos ícones e lembra a escolha', () => {
    auth.areas = [...PLATFORM_AREAS];
    renderShell();
    fireEvent.click(screen.getByRole('button', { name: 'Alternar menu' }));
    expect(menu().getByRole('button', { name: 'Trocar de app' })).toBeTruthy();
    expect(menu().getByRole('link', { name: 'Planos' })).toBeTruthy();
    expect(window.localStorage.getItem('orvya.console.collapsed')).toBe('1');
    window.localStorage.removeItem('orvya.console.collapsed');
  });

  it('a conta fica no rodapé, sem volta ao app de um dos dois nem versão de um deles', async () => {
    auth.areas = ['PLATFORM'];
    // Mesmo quem participa de um escritório: o console é dos dois apps, não uma área do Orvya.
    auth.memberships = [{ tenantId: 't1' }];
    renderShell();
    const account = menu().getByRole('button', { name: 'Administrador' });
    expect(account.textContent).toContain('Administrador');
    // A versão de cada app fica no seletor do topo, não na conta.
    expect(account.textContent).not.toContain('2026.11.3');
    expect(account.getAttribute('aria-haspopup')).toBe('menu');
    fireEvent.keyDown(account, { key: 'Enter' });
    const items = (await screen.findAllByRole('menuitem')).map((entry) => entry.textContent);
    expect(items).toEqual(['Meu perfil', 'Sair']);
  });

  it('troca entre Dashboard, Orvya e ODSign, cada um com o próprio menu', async () => {
    auth.areas = [...PLATFORM_AREAS];
    renderShell('/superadmin', { state: 'on', modules: ['accounts', 'users', 'billing', 'plans', 'system'] });
    const destinations = () =>
      within(menu().getByRole('navigation', { name: 'Destinos do painel' }))
        .getAllByRole('link')
        .map((link) => link.textContent);
    // O símbolo no quadrado, o nome em cima e o que o app é embaixo.
    const current = menu().getByRole('button', { name: 'Trocar de app: Dashboard, Visão geral dos apps' });
    expect(current.textContent).toBe('DashboardVisão geral dos apps');
    expect(current.querySelector('[data-app-tile] [data-symbol="layout-dashboard"]')).toBeTruthy();
    expect(destinations()).toEqual([
      'Início',
      'Contas',
      'Cobranças',
      'Integrações',
      'Atividades',
      'Servidor',
      'Equipe',
    ]);
    let apps = await openApps();
    expect(apps.getByRole('menuitem', { name: /^Dashboard:/ }).getAttribute('aria-current')).toBe('true');
    // Cada app com o próprio símbolo.
    for (const [name, symbol] of [
      ['Dashboard', 'layout-dashboard'],
      ['Orvya', 'orvya'],
      ['ODSign', 'odsign'],
    ])
      expect(
        apps.getByRole('menuitem', { name: new RegExp(`^${name}:`) }).querySelector(`[data-symbol="${symbol}"]`),
        name,
      ).toBeTruthy();
    fireEvent.click(apps.getByRole('menuitem', { name: /^Orvya:/ }));
    expect(screen.getByLabelText('Endereço').textContent).toBe('/superadmin/orvya');
    expect(destinations()).toEqual(DESTINATIONS);
    // Ao fechar, a lista devolve o foco ao botão logo depois; aberta de novo antes disso, ela se fecharia.
    await waitFor(() =>
      expect(document.activeElement).toBe(menu().getByRole('button', { name: /^Trocar de app/ })),
    );
    apps = await openApps();
    fireEvent.click(apps.getByRole('menuitem', { name: /^ODSign:/ }));
    expect(screen.getByLabelText('Endereço').textContent).toBe('/superadmin/odsign');
    // O que o ODSign também tem aparece com o mesmo nome e na mesma ordem; sem o módulo lá, o destino não aparece.
    expect(destinations()).toEqual(
      DESTINATIONS.filter((name) => !['Orvya IA', 'Repositório', 'Integrações'].includes(name)),
    );
  });

  it('mostra a versão do Orvya e do ODSign no seletor e, sem ela, o que o app é', async () => {
    auth.areas = [...PLATFORM_AREAS];
    renderShell('/superadmin/orvya', { state: 'on', modules: ['accounts'], version: '2.0.1' });
    expect(menu().getByRole('button', { name: 'Trocar de app: Orvya, Versão 2026.11.3' })).toBeTruthy();
    const apps = await openApps();
    expect(apps.getByRole('menuitem', { name: 'ODSign: Versão 2.0.1' })).toBeTruthy();
    cleanup();
    renderShell('/superadmin/odsign', { state: 'on', modules: ['accounts'] });
    expect(menu().getByRole('button', { name: 'Trocar de app: ODSign, Assinatura digital' })).toBeTruthy();
  });

  it('cada app do seletor leva à primeira página que a pessoa abre nele', async () => {
    auth.areas = ['CLIENTS'];
    renderShell('/superadmin/orvya', { state: 'on', modules: ['users'] });
    const apps = await openApps();
    expect(apps.getByRole('menuitem', { name: /^Dashboard:/ }).getAttribute('href')).toBe(
      '/superadmin/geral/accounts',
    );
    expect(apps.getByRole('menuitem', { name: /^ODSign:/ }).getAttribute('href')).toBe(
      '/superadmin/odsign/accounts/users',
    );
  });
});

function Notify() {
  const toast = useToast();
  return (
    <button type="button" onClick={() => toast.error('Identificador em uso')}>
      Avisar
    </button>
  );
}

describe('avisos', () => {
  it('ficam no canto inferior esquerdo com o painel aberto, sem cobrir o rodapé das gavetas à direita', async () => {
    auth.areas = [...PLATFORM_AREAS];
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    clients.push(client);
    const tree = (shell: boolean) => (
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/superadmin']}>
          <FeedbackProvider>
            {shell && <SuperAdminShell />}
            <Notify />
          </FeedbackProvider>
        </MemoryRouter>
      </QueryClientProvider>
    );
    const corner = () => {
      const toaster = document.querySelector('[data-sonner-toaster]');
      return `${toaster?.getAttribute('data-y-position')}-${toaster?.getAttribute('data-x-position')}`;
    };
    const view = render(tree(true));
    fireEvent.click(screen.getByRole('button', { name: 'Avisar' }));
    expect(await screen.findByText('Identificador em uso')).toBeTruthy();
    expect(corner()).toBe('bottom-left');
    // Fora do painel (o app dos escritórios), os avisos voltam ao canto padrão.
    view.rerender(tree(false));
    await waitFor(() => expect(corner()).toBe('bottom-right'));
  });
});

/** Abre a barra de comandos pelo campo do topo e digita o termo. Escolher um resultado fecha a barra. */
async function search(value: string) {
  fireEvent.click(screen.getByRole('button', { name: /^Buscar…/ }));
  fireEvent.change(await screen.findByRole('combobox', { name: 'Buscar ou ir para' }), { target: { value } });
}

describe('barra de comandos', () => {
  it('encontra Cupons para quem cuida da cobrança sem consultar a API e não mostra o assistente, que foi removido', async () => {
    auth.areas = ['BILLING'];
    const get = vi.spyOn(api, 'get').mockResolvedValue({ tenants: [], users: [], invoices: [] });
    renderShell();
    expect(screen.queryByRole('link', { name: 'Suporte por IA' })).toBeNull();
    await search('cupons');
    fireEvent.click(await screen.findByRole('option', { name: /Planos/ }, { timeout: 5000 }));
    expect(screen.getByLabelText('Endereço').textContent).toBe('/superadmin/plans');
    // Sem acesso total, a pesquisa só lista páginas: nenhuma consulta de escritórios, usuários ou cobranças.
    expect(get.mock.calls.map(([path]) => path)).not.toContain('/superadmin/search');
  });

  it('não oferece páginas de outras áreas', async () => {
    auth.areas = ['PLATFORM'];
    vi.spyOn(api, 'get').mockResolvedValue({ tenants: [], users: [], invoices: [] });
    renderShell();
    expect(menu().queryByRole('link', { name: 'Cobranças' })).toBeNull();
    await search('faturas');
    expect(await screen.findByText('Nada encontrado.')).toBeTruthy();
    expect(screen.queryByRole('option', { name: /Cobranças/ })).toBeNull();
  });

  it('com acesso total, traz escritórios, usuários e cobranças nos endereços novos', async () => {
    auth.areas = [...PLATFORM_AREAS];
    const get = vi.spyOn(api, 'get').mockResolvedValue({
      tenants: [{ id: 't1', name: 'Silva Advocacia', slug: 'silva', status: 'ACTIVE' }],
      users: [{ id: 'u1', name: 'Ana Souza', email: 'ana@example.test' }],
      invoices: [
        { id: 'i1', asaasPaymentId: null, tenantName: 'Costa Advogados', value: '99.90', status: 'PENDING' },
      ],
    });
    renderShell();
    await search('silva');
    expect(await screen.findByRole('option', { name: /Silva Advocacia/ })).toBeTruthy();
    expect(get).toHaveBeenCalledWith('/superadmin/search', { q: 'silva' }, expect.anything());
    fireEvent.click(screen.getByRole('option', { name: /Ana Souza/ }));
    expect(screen.getByLabelText('Endereço').textContent).toBe('/superadmin/accounts/users/u1');
    await search('costa');
    fireEvent.click(await screen.findByRole('option', { name: /Costa Advogados/ }));
    expect(screen.getByLabelText('Endereço').textContent).toBe('/superadmin/billing/invoices/i1');
    await search('silva');
    fireEvent.click(await screen.findByRole('option', { name: /Silva Advocacia/ }));
    expect(screen.getByLabelText('Endereço').textContent).toBe('/superadmin/accounts/offices/t1');
  });
});
