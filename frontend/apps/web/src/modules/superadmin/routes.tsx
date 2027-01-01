import { lazy } from 'react';
import { Navigate, useLocation, useParams, type RouteObject } from 'react-router-dom';
import {
  accountsPath,
  billingPath,
  conversionsPath,
  integrationPath,
  invoicePath,
  officePath,
  orvyaPath,
  plansPath,
  repositoryPath,
  settingsPath,
  type OfficeTab,
  teamPath,
  type UserTab,
  userPath,
} from './paths';
import { useSaPerms } from './ui';

// Rotas do Console Admin, relativas a /superadmin.
const P = {
  Dashboard: lazy(() => import('./pages/DashboardPage')),
  System: lazy(() => import('./pages/system/SystemPage')),
  Accounts: lazy(() => import('./pages/accounts/AccountsPage')),
  Acquisition: lazy(() => import('./pages/acquisition/AcquisitionPage')),
  AcquisitionLayout: lazy(() => import('./pages/acquisition/AcquisitionLayout')),
  Conversions: lazy(() => import('./pages/acquisition/ConversionsPage')),
  OfficeDetail: lazy(() => import('./pages/accounts/OfficeDetailPage')),
  UserDetail: lazy(() => import('./pages/UserDetailPage')),
  OrvyaIA: lazy(() => import('./pages/captain/CaptainPage')),
  Plans: lazy(() => import('./pages/plans/PlansPage')),
  Billing: lazy(() => import('./pages/billing/BillingPage')),
  InvoiceDetail: lazy(() => import('./pages/InvoiceDetailPage')),
  Cli: lazy(() => import('./pages/cli/CliPage')),
  Repository: lazy(() => import('./pages/repository/RepositoryPage')),
  Integrations: lazy(() => import('./pages/integrations/IntegrationsOverviewPage')),
  IntegrationDetail: lazy(() => import('./pages/integrations/IntegrationDetailPage')),
  Activity: lazy(() => import('./pages/activity/ActivityPage')),
  Settings: lazy(() => import('./pages/settings/SettingsPage')),
  SignupScreens: lazy(() => import('./pages/settings/SignupScreensPage')),
  Profile: lazy(() => import('./pages/ProfilePage')),
};
const NotFound = lazy(() => import('@/pages/NotFoundPage'));
const Search = {
  Layout: lazy(() => import('./searchApi/Layout')),
  Overview: lazy(() => import('./searchApi/OverviewPage')),
  Board: lazy(() => import('./searchApi/BoardPage')),
  Court: lazy(() => import('./searchApi/CourtPage')),
  Source: lazy(() => import('./searchApi/SourcePage')),
  Captcha: lazy(() => import('./searchApi/CaptchaPage')),
  Credentials: lazy(() => import('./searchApi/CredentialsPage')),
  Coverage: lazy(() => import('./searchApi/CoveragePage')),
  Egress: lazy(() => import('./searchApi/EgressPage')),
  Trts: lazy(() => import('./searchApi/TrtPage')),
};
// ODSign no console (docs/modulos/console-odsign.md).
const Ods = {
  Area: lazy(() => import('./odsign/OdsignArea')),
  Open: lazy(() => import('./odsign/OpenPage')),
  Dashboard: lazy(() => import('./odsign/pages/DashboardPage')),
  Accounts: lazy(() => import('./odsign/pages/AccountsPage')),
  Account: lazy(() => import('./odsign/pages/AccountPage')),
  Users: lazy(() => import('./odsign/pages/UsersPage')),
  User: lazy(() => import('./odsign/pages/UserPage')),
  Links: lazy(() => import('./odsign/pages/LinksPage')),
  Plans: lazy(() => import('./odsign/pages/PlansPage')),
  UsagePrices: lazy(() => import('./odsign/pages/UsagePricesPage')),
  Coupons: lazy(() => import('./odsign/pages/CouponsPage')),
  Partners: lazy(() => import('./odsign/pages/PartnersPage')),
  Billing: lazy(() => import('./odsign/pages/BillingPage')),
  Origin: lazy(() => import('./odsign/pages/OriginPage')),
  Features: lazy(() => import('./odsign/pages/FeaturesPage')),
  Integrations: lazy(() => import('./odsign/pages/IntegrationsPage')),
  Support: lazy(() => import('./odsign/pages/SupportPage')),
  Whatsapp: lazy(() => import('./odsign/pages/WhatsappPage')),
  Sms: lazy(() => import('./odsign/pages/SmsPage')),
  Activity: lazy(() => import('./odsign/pages/ActivityPage')),
  System: lazy(() => import('./odsign/pages/SystemPage')),
  Settings: lazy(() => import('./odsign/pages/SettingsPage')),
};
// O servidor e os dois apps juntos.
const General = {
  Dashboard: lazy(() => import('./general/GeneralDashboardPage')),
  Server: lazy(() => import('./general/ServerPage')),
  Team: lazy(() => import('./general/TeamPage')),
  Accounts: lazy(() => import('./general/AccountsPage')),
  Billing: lazy(() => import('./general/BillingPage')),
  Integrations: lazy(() => import('./general/IntegrationsPage')),
  Activity: lazy(() => import('./general/ActivityPage')),
};
const Indices = lazy(() => import('./pages/integrations/IndicesIntegrationPage'));

/** O início do console: o painel do servidor; quem não tem a área Operação técnica vai ao do Orvya, que mostra o que pode. */
function Home() {
  return useSaPerms().canOperations ? <General.Dashboard /> : <Navigate to={orvyaPath} replace />;
}

/** Mantém a busca e os filtros da URL antiga ao redirecionar (ex.: `/superadmin/tenants?status=TRIAL`). */
function Redirect({
  to,
}: {
  to: string | ((params: Record<string, string | undefined>, search: URLSearchParams) => string);
}) {
  const params = useParams();
  const location = useLocation();
  const search = new URLSearchParams(location.search);
  const target = typeof to === 'function' ? to(params, search) : to;
  const [path, query = ''] = target.split('?');
  const merged = new URLSearchParams(query);
  search.forEach((value, key) => {
    if (!merged.has(key)) merged.set(key, value);
  });
  const text = merged.toString();
  return <Navigate to={`${path}${text ? `?${text}` : ''}${location.hash}`} replace />;
}

const OFFICE_TABS: Record<string, OfficeTab> = {
  overview: 'overview',
  users: 'members',
  billing: 'billing',
  limits: 'plan',
  integrations: 'integrations',
  audit: 'activity',
  exports: 'exports',
};
const USER_TABS: Record<string, UserTab> = {
  tenants: 'tenants',
  sessions: 'sessions',
  devices: 'devices',
  audit: 'audit',
};
const SEARCH_SOURCES = new Set([
  'estaduais',
  'federais',
  'superiores',
  'jusbr',
  'trts',
  'djen',
  'lista-diaria',
  '2captcha',
  'credenciais',
  'cobertura',
  'saidas',
  'tribunais',
]);

export const routes: RouteObject[] = [
  { index: true, element: <Home /> },
  { path: 'server', element: <General.Server /> },
  { path: 'team', element: <General.Team /> },
  { path: 'geral/accounts', element: <General.Accounts /> },
  { path: 'geral/billing', element: <General.Billing /> },
  { path: 'geral/integrations', element: <General.Integrations /> },
  { path: 'geral/activity', element: <General.Activity /> },

  { path: 'orvya', element: <P.Dashboard /> },
  { path: 'accounts', element: <P.Accounts /> },
  { path: 'accounts/offices/:id', element: <P.OfficeDetail /> },
  { path: 'accounts/users/:id', element: <P.UserDetail /> },
  {
    path: 'acquisition',
    element: <P.AcquisitionLayout />,
    children: [
      { index: true, element: <P.Acquisition /> },
      { path: 'conversions', element: <P.Conversions /> },
    ],
  },
  { path: 'captain', element: <P.OrvyaIA /> },
  { path: 'plans', element: <P.Plans /> },
  { path: 'billing', element: <P.Billing /> },
  { path: 'billing/invoices/:id', element: <P.InvoiceDetail /> },
  { path: 'features', element: <Redirect to={plansPath('functions')} /> },
  { path: 'repository', element: <P.Repository /> },
  // As revisões por IA saíram em 01/12/2026; o Git pelo painel ficou no Repositório.
  { path: 'reviews', element: <Navigate to={repositoryPath()} replace /> },
  { path: 'integrations', element: <P.Integrations /> },
  {
    path: 'integrations/courts',
    element: <Search.Layout />,
    children: [
      { index: true, element: <Search.Board /> },
      { path: 'estaduais', element: <Search.Overview segment="STATE" /> },
      { path: 'federais', element: <Search.Overview segment="FEDERAL" /> },
      { path: 'superiores', element: <Search.Overview segment="SUPERIOR" /> },
      { path: 'tribunais', element: <Navigate to={`${integrationPath('courts')}/estaduais`} replace /> },
      { path: 'tribunais/:slug', element: <Search.Court /> },
      ...['jusbr', 'djen', 'lista-diaria'].map((path) => ({ path, element: <Search.Source /> })),
      { path: 'trts', element: <Search.Trts /> },
      { path: '2captcha', element: <Search.Captcha /> },
      { path: 'credenciais', element: <Search.Credentials /> },
      { path: 'cobertura', element: <Search.Coverage /> },
      { path: 'saidas', element: <Search.Egress /> },
    ],
  },
  { path: 'integrations/indices', element: <Indices /> },
  { path: 'integrations/ads-conversions', element: <Redirect to={conversionsPath} /> },
  { path: 'integrations/github', element: <Navigate to={repositoryPath()} replace /> },
  { path: 'integrations/:key', element: <P.IntegrationDetail /> },
  { path: 'cli', element: <P.Cli /> },
  { path: 'activity', element: <P.Activity /> },
  { path: 'system', element: <P.System /> },
  { path: 'settings', element: <P.Settings /> },
  { path: 'settings/telas-do-cadastro', element: <P.SignupScreens /> },
  { path: 'profile', element: <P.Profile /> },

  { path: 'odsign/abrir', element: <Ods.Open /> },
  {
    path: 'odsign',
    element: <Ods.Area />,
    children: [
      { index: true, element: <Ods.Dashboard /> },
      { path: 'accounts', element: <Ods.Accounts /> },
      { path: 'accounts/users', element: <Ods.Users /> },
      { path: 'accounts/users/:id', element: <Ods.User /> },
      { path: 'accounts/links', element: <Ods.Links /> },
      { path: 'accounts/:id', element: <Ods.Account /> },
      { path: 'acquisition', element: <Ods.Origin /> },
      { path: 'plans', element: <Ods.Plans /> },
      { path: 'plans/functions', element: <Ods.Features /> },
      { path: 'plans/usage', element: <Ods.UsagePrices /> },
      { path: 'plans/coupons', element: <Ods.Coupons /> },
      { path: 'plans/partners', element: <Ods.Partners /> },
      { path: 'billing', element: <Ods.Billing /> },
      { path: 'integrations', element: <Ods.Integrations /> },
      { path: 'integrations/support', element: <Ods.Support /> },
      { path: 'integrations/whatsapp', element: <Ods.Whatsapp /> },
      { path: 'integrations/sms', element: <Ods.Sms /> },
      { path: 'activity', element: <Ods.Activity /> },
      { path: 'system', element: <Ods.System /> },
      { path: 'settings', element: <Ods.Settings /> },
      { path: '*', element: <NotFound /> },
    ],
  },

  // Endereços anteriores → destino consolidado.
  { path: 'tenants', element: <Redirect to={accountsPath('offices')} /> },
  { path: 'tenants/new', element: <Redirect to={accountsPath('offices', { new: 'office' })} /> },
  {
    path: 'tenants/:id/:tab?',
    element: <Redirect to={(p) => officePath(p.id ?? '', OFFICE_TABS[p.tab ?? 'overview'] ?? 'overview')} />,
  },
  { path: 'users', element: <Redirect to={accountsPath('users')} /> },
  {
    path: 'users/:id',
    element: <Redirect to={(p, search) => userPath(p.id ?? '', USER_TABS[search.get('tab') ?? 'tenants'])} />,
  },
  { path: 'limits', element: <Redirect to={accountsPath('offices')} /> },
  { path: 'admins', element: <Redirect to={teamPath()} /> },
  { path: 'coupons', element: <Redirect to={plansPath('coupons')} /> },
  { path: 'plans/new', element: <Redirect to={plansPath('plans', { edit: 'new' })} /> },
  { path: 'plans/:id', element: <Redirect to={(p) => plansPath('plans', { edit: p.id })} /> },
  { path: 'subscriptions', element: <Redirect to={billingPath('subscriptions')} /> },
  { path: 'invoices', element: <Redirect to={billingPath('invoices')} /> },
  { path: 'invoices/:id', element: <Redirect to={(p) => invoicePath(p.id ?? '')} /> },
  { path: 'dunning', element: <Redirect to={billingPath('dunning')} /> },
  { path: 'billing/reconciliation', element: <Redirect to={billingPath('reconciliation')} /> },
  {
    path: 'billing/webhooks',
    element: <Redirect to={billingPath('reconciliation', { section: 'webhooks' })} />,
  },
  { path: 'billing/metrics', element: <Redirect to={billingPath('results')} /> },
  { path: 'feature-flags', element: <Redirect to={plansPath('functions')} /> },
  { path: 'notices', element: <Redirect to={settingsPath('communication')} /> },
  { path: 'audit', element: <Redirect to="/superadmin/activity" /> },
  { path: 'api-buscas', element: <Redirect to={integrationPath('courts')} /> },
  { path: 'api-buscas/referencia', element: <NotFound /> },
  {
    path: 'api-buscas/tribunais/:slug',
    element: <Redirect to={(p) => `${integrationPath('courts')}/tribunais/${p.slug ?? ''}`} />,
  },
  {
    path: 'api-buscas/:source',
    element: (
      <Redirect
        to={(p) => `${integrationPath('courts')}${SEARCH_SOURCES.has(p.source ?? '') ? `/${p.source}` : ''}`}
      />
    ),
  },
  { path: '*', element: <NotFound /> },
];
