import { Suspense } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ADMIN_NAV, GENERAL_NAV } from '@/layouts/superAdminNav';
import { routes } from './routes';

const perms = vi.hoisted(() => ({ canOperations: true }));
vi.mock('./ui', async (original) => ({
  ...(await original<typeof import('./ui')>()),
  useSaPerms: () => perms,
}));

// As páginas são substituídas por marcadores: aqui importa só qual rota abre e para onde cada endereço leva.
vi.mock('./general/GeneralDashboardPage', () => ({ default: () => 'Página: Painel geral' }));
vi.mock('./general/ServerPage', () => ({ default: () => 'Página: Servidor' }));
vi.mock('./general/TeamPage', () => ({ default: () => 'Página: Equipe' }));
vi.mock('./general/AccountsPage', () => ({ default: () => 'Página: Contas dos dois apps' }));
vi.mock('./general/BillingPage', () => ({ default: () => 'Página: Cobranças dos dois apps' }));
vi.mock('./general/IntegrationsPage', () => ({ default: () => 'Página: Integrações dos dois apps' }));
vi.mock('./general/ActivityPage', () => ({ default: () => 'Página: Atividades dos dois apps' }));
vi.mock('./pages/DashboardPage', () => ({ default: () => 'Página: Painel do Orvya' }));
vi.mock('./pages/system/SystemPage', () => ({ default: () => 'Página: Sistema' }));
vi.mock('./pages/accounts/AccountsPage', () => ({ default: () => 'Página: Contas e usuários' }));
vi.mock('./pages/accounts/OfficeDetailPage', () => ({ default: () => 'Página: Escritório' }));
vi.mock('./pages/UserDetailPage', () => ({ default: () => 'Página: Usuário' }));
vi.mock('./pages/captain/CaptainPage', () => ({ default: () => 'Página: Orvya IA' }));
vi.mock('./pages/plans/PlansPage', () => ({ default: () => 'Página: Planos' }));
vi.mock('./pages/billing/BillingPage', () => ({ default: () => 'Página: Cobranças' }));
vi.mock('./pages/InvoiceDetailPage', () => ({ default: () => 'Página: Fatura' }));
vi.mock('./pages/cli/CliPage', () => ({ default: () => 'Página: CLI' }));
vi.mock('./pages/repository/RepositoryPage', () => ({ default: () => 'Página: Repositório' }));
vi.mock('./pages/acquisition/AcquisitionPage', () => ({ default: () => 'Página: Aquisição' }));
vi.mock('./pages/acquisition/AcquisitionLayout', async () => {
  const { Outlet } = await import('react-router-dom');
  return { default: () => <Outlet /> };
});
vi.mock('./pages/acquisition/ConversionsPage', () => ({ default: () => 'Página: Conversões' }));
vi.mock('./pages/integrations/IntegrationsOverviewPage', () => ({ default: () => 'Página: Integrações' }));
vi.mock('./pages/integrations/IntegrationDetailPage', () => ({ default: () => 'Página: Integração' }));
vi.mock('./pages/integrations/IndicesIntegrationPage', () => ({ default: () => 'Página: Índices' }));
vi.mock('./pages/activity/ActivityPage', () => ({ default: () => 'Página: Atividades' }));
vi.mock('./pages/settings/SettingsPage', () => ({ default: () => 'Página: Configurações' }));
vi.mock('./pages/ProfilePage', () => ({ default: () => 'Página: Perfil' }));
vi.mock('@/pages/NotFoundPage', () => ({ default: () => 'Página não encontrada' }));
vi.mock('./searchApi/Layout', async () => {
  const { createElement, Fragment } = await import('react');
  const { Outlet: Children } = await import('react-router-dom');
  return { default: () => createElement(Fragment, null, 'Consultas judiciais › ', createElement(Children)) };
});
vi.mock('./searchApi/BoardPage', () => ({ default: () => 'Página: Visão geral das consultas' }));
vi.mock('./searchApi/OverviewPage', () => ({ default: () => 'Página: Tribunais' }));
vi.mock('./searchApi/CourtPage', () => ({ default: () => 'Página: Tribunal' }));
vi.mock('./searchApi/SourcePage', () => ({ default: () => 'Página: Fonte' }));
vi.mock('./searchApi/CaptchaPage', () => ({ default: () => 'Página: 2Captcha' }));
vi.mock('./searchApi/CredentialsPage', () => ({ default: () => 'Página: Credenciais' }));
vi.mock('./searchApi/CoveragePage', () => ({ default: () => 'Página: Cobertura' }));

afterEach(() => {
  cleanup();
  perms.canOperations = true;
});

function open(entry: string) {
  const router = createMemoryRouter(
    [
      {
        path: '/superadmin',
        element: (
          <Suspense fallback={<p>Carregando…</p>}>
            <Outlet />
          </Suspense>
        ),
        children: routes,
      },
    ],
    { initialEntries: [entry] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

const where = (router: ReturnType<typeof open>) =>
  `${router.state.location.pathname}${router.state.location.search}${router.state.location.hash}`;

describe('rotas do Super Admin', () => {
  it('cada destino do menu abre a própria página, sem redirecionar', async () => {
    const pages: Record<string, string> = {
      Início: 'Página: Painel do Orvya',
      'Contas e usuários': 'Página: Contas e usuários',
      Aquisição: 'Página: Aquisição',
      'Orvya IA': 'Página: Orvya IA',
      Planos: 'Página: Planos',
      Cobranças: 'Página: Cobranças',
      Integrações: 'Página: Integrações',
      Repositório: 'Página: Repositório',
      Atividades: 'Página: Atividades',
      Sistema: 'Página: Sistema',
      Configurações: 'Página: Configurações',
    };
    const general: Record<string, string> = {
      Início: 'Página: Painel geral',
      Contas: 'Página: Contas dos dois apps',
      Cobranças: 'Página: Cobranças dos dois apps',
      Integrações: 'Página: Integrações dos dois apps',
      Atividades: 'Página: Atividades dos dois apps',
      Servidor: 'Página: Servidor',
      CLI: 'Página: CLI',
      Equipe: 'Página: Equipe',
    };
    for (const [item, page] of [
      ...GENERAL_NAV.map((entry) => [entry, general[entry.label]] as const),
      ...ADMIN_NAV.map((entry) => [entry, pages[entry.label]] as const),
    ]) {
      const router = open(item.to);
      expect(await screen.findByText(page), item.to).toBeTruthy();
      expect(where(router)).toBe(item.to);
      cleanup();
    }
  });

  it('o início é o painel do servidor; sem a área Operação, leva ao Painel do Orvya', async () => {
    perms.canOperations = false;
    const router = open('/superadmin');
    expect(await screen.findByText('Página: Painel do Orvya')).toBeTruthy();
    expect(where(router)).toBe('/superadmin/orvya');
  });

  it.each([
    ['/superadmin/integrations/ads-conversions', '/superadmin/acquisition/conversions', 'Página: Conversões'],
    ['/superadmin/integrations/github', '/superadmin/repository', 'Página: Repositório'],
    ['/superadmin/reviews?tab=history', '/superadmin/repository', 'Página: Repositório'],
    ['/superadmin/tenants', '/superadmin/accounts', 'Página: Contas e usuários'],
    ['/superadmin/tenants?status=TRIAL', '/superadmin/accounts?status=TRIAL', 'Página: Contas e usuários'],
    ['/superadmin/tenants/new', '/superadmin/accounts?new=office', 'Página: Contas e usuários'],
    ['/superadmin/tenants/t1', '/superadmin/accounts/offices/t1', 'Página: Escritório'],
    ['/superadmin/tenants/t1/limits', '/superadmin/accounts/offices/t1?tab=plan', 'Página: Escritório'],
    ['/superadmin/tenants/t1/audit', '/superadmin/accounts/offices/t1?tab=activity', 'Página: Escritório'],
    ['/superadmin/users', '/superadmin/accounts?tab=users', 'Página: Contas e usuários'],
    ['/superadmin/users/u1?tab=sessions', '/superadmin/accounts/users/u1?tab=sessions', 'Página: Usuário'],
    ['/superadmin/limits', '/superadmin/accounts', 'Página: Contas e usuários'],
    ['/superadmin/admins', '/superadmin/team', 'Página: Equipe'],
    ['/superadmin/coupons', '/superadmin/plans?tab=coupons', 'Página: Planos'],
    ['/superadmin/coupons?q=promo#lista', '/superadmin/plans?tab=coupons&q=promo#lista', 'Página: Planos'],
    ['/superadmin/plans/new', '/superadmin/plans?edit=new', 'Página: Planos'],
    ['/superadmin/plans/p1', '/superadmin/plans?edit=p1', 'Página: Planos'],
    ['/superadmin/subscriptions', '/superadmin/billing?tab=subscriptions', 'Página: Cobranças'],
    ['/superadmin/invoices', '/superadmin/billing', 'Página: Cobranças'],
    ['/superadmin/invoices/i1', '/superadmin/billing/invoices/i1', 'Página: Fatura'],
    ['/superadmin/dunning', '/superadmin/billing?tab=dunning', 'Página: Cobranças'],
    [
      '/superadmin/billing/webhooks',
      '/superadmin/billing?tab=reconciliation&section=webhooks',
      'Página: Cobranças',
    ],
    ['/superadmin/billing/metrics', '/superadmin/billing?tab=results', 'Página: Cobranças'],
    ['/superadmin/audit', '/superadmin/activity', 'Página: Atividades'],
    ['/superadmin/feature-flags', '/superadmin/plans?tab=functions', 'Página: Planos'],
    ['/superadmin/features?q=chave', '/superadmin/plans?tab=functions&q=chave', 'Página: Planos'],
    ['/superadmin/notices', '/superadmin/settings?tab=communication', 'Página: Configurações'],
    ['/superadmin/api-buscas', '/superadmin/integrations/courts', 'Página: Visão geral das consultas'],
    [
      '/superadmin/integrations/courts/tribunais',
      '/superadmin/integrations/courts/estaduais',
      'Página: Tribunais',
    ],
    ['/superadmin/api-buscas/djen', '/superadmin/integrations/courts/djen', 'Página: Fonte'],
    [
      '/superadmin/api-buscas/tribunais/tjsp',
      '/superadmin/integrations/courts/tribunais/tjsp',
      'Página: Tribunal',
    ],
  ])('redireciona o endereço antigo %s para %s', async (from, to, page) => {
    const router = open(from);
    expect(await screen.findByText(page, { exact: false })).toBeTruthy();
    expect(where(router)).toBe(to);
  });

  it.each([
    '/superadmin/support',
    '/superadmin/mail',
    '/superadmin/support/whatsapp',
    '/superadmin/ops',
    '/superadmin/ops/servers/s1',
    '/superadmin/ops/servers/s1/docker',
    '/superadmin/ops/cli',
    '/superadmin/database',
    '/superadmin/assistente',
    '/superadmin/api-buscas/referencia',
  ])('páginas retiradas não existem mais: %s', async (path) => {
    const router = open(path);
    expect(await screen.findByText('Página não encontrada')).toBeTruthy();
    expect(where(router)).toBe(path);
  });
});
