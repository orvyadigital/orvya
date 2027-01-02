import { describe, expect, it } from 'vitest';
import {
  hasPlatformArea,
  PLATFORM_AREAS,
  platformAreasAnyForPage,
  platformAreasForPage,
  type PlatformArea,
} from '@orvya/shared';
import {
  activeChild,
  ADMIN_APPS,
  ADMIN_NAV,
  ADMIN_NAV_GROUPS,
  adminAppOf,
  canOpen,
  GENERAL_NAV,
  isNavItemActive,
  ODSIGN_NAV,
  visibleNav,
  type AdminApp,
  type AdminNavItem,
} from './superAdminNav';

const user = (
  areas: PlatformArea[],
  extra: { platformRole?: string; isPrimarySuperAdmin?: boolean; cliAccess?: boolean } = {},
) => ({ platformRole: 'SUPER_ADMIN', platformAreas: areas, isPrimarySuperAdmin: false, ...extra });
const full = user([...PLATFORM_AREAS]);
// O Repositório só aparece com `features.gitPanel` do /auth/me; as contas abaixo já têm a chave ligada.
const FEATURES = { gitPanel: true };
const MODULES = ['accounts', 'users', 'billing', 'plans', 'integrations', 'system', 'team'];
const MENUS: Record<AdminApp, AdminNavItem[]> = {
  general: GENERAL_NAV,
  orvya: ADMIN_NAV,
  odsign: ODSIGN_NAV,
};
const open = (
  app: AdminApp,
  who: ReturnType<typeof user>,
  {
    search = '',
    features = FEATURES,
    modules = MODULES,
  }: { search?: string; features?: Record<string, boolean>; modules?: string[] } = {},
) => visibleNav(who, search, features, app, modules);
const labels = (...args: Parameters<typeof open>) => open(...args).map((entry) => entry.label);
const item = (label: string, app: AdminApp = 'orvya') => MENUS[app].find((entry) => entry.label === label)!;
/** Todas as combinações de áreas (inclusive nenhuma). */
const combinations = PLATFORM_AREAS.reduce<PlatformArea[][]>(
  (all, area) => [...all, ...all.map((set) => [...set, area])],
  [[]],
);

describe('os três menus do console', () => {
  it('cada um tem os destinos combinados, nesta ordem', () => {
    expect(GENERAL_NAV.map((entry) => entry.label)).toEqual([
      'Início',
      'Contas',
      'Cobranças',
      'Integrações',
      'Atividades',
      'Servidor',
      'CLI',
      'Equipe',
    ]);
    expect(ADMIN_NAV.map((entry) => entry.label)).toEqual([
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
    ]);
    const all = Object.values(MENUS).flatMap((menu) => menu.map((entry) => entry.to));
    expect(new Set(all).size).toBe(all.length);
  });

  it('tudo o que o ODSign tem existe no Orvya com o mesmo nome, ícone, grupo e ordem', () => {
    const shared = ADMIN_NAV.filter((entry) => ODSIGN_NAV.some((other) => other.label === entry.label));
    expect(ODSIGN_NAV.map((entry) => entry.label)).toEqual(shared.map((entry) => entry.label));
    for (const entry of ODSIGN_NAV) {
      expect(entry.icon, entry.label).toBe(item(entry.label).icon);
      expect(entry.group, entry.label).toBe(item(entry.label).group);
    }
  });

  it('o que Dashboard tem em comum com os apps também, e os grupos seguem a mesma ordem nos três', () => {
    for (const entry of GENERAL_NAV.filter((one) => item(one.label))) {
      expect(entry.icon, entry.label).toBe(item(entry.label).icon);
      expect(entry.group, entry.label).toBe(item(entry.label).group);
    }
    for (const menu of Object.values(MENUS)) {
      expect(menu[0].group).toBeUndefined();
      const groups = [...new Set(menu.slice(1).map((entry) => entry.group))];
      expect(groups).toEqual([...ADMIN_NAV_GROUPS]);
      // Cada grupo é um bloco só: nenhum destino volta a um grupo que já passou.
      expect(menu.slice(1).map((entry) => entry.group)).toEqual(
        groups.flatMap((group) => menu.filter((entry) => entry.group === group).map(() => group)),
      );
    }
  });

  it('todo destino tem área mapeada (nenhum cai na regra de página desconhecida)', () => {
    for (const { to } of Object.values(MENUS).flat())
      expect(platformAreasForPage(to).length, to).toBeLessThan(PLATFORM_AREAS.length);
    for (const unknown of ['/superadmin/nova', '/superadmin/odsign/nova', '/superadmin/geral/nova'])
      expect(platformAreasForPage(unknown), unknown).toEqual([...PLATFORM_AREAS]);
  });

  it('nunca oferecem uma página que a guarda de rota recusaria', () => {
    for (const { key } of ADMIN_APPS)
      for (const areas of combinations) {
        const who = user(areas);
        for (const entry of open(key, who)) {
          const anyOf = platformAreasAnyForPage(entry.to);
          const guard =
            platformAreasForPage(entry.to).every((area) => hasPlatformArea(who, area)) &&
            (!anyOf || anyOf.some((area) => hasPlatformArea(who, area)));
          expect(guard, `${entry.to} com ${areas.join(',') || 'nenhuma área'}`).toBe(true);
        }
      }
  });

  it('o endereço diz qual menu o console mostra', () => {
    for (const path of ['', '/', '/server', '/cli', '/team', '/profile', '/geral/billing'])
      expect(adminAppOf(`/superadmin${path}`), path).toBe('general');
    for (const path of ['/orvya', '/accounts/offices/1', '/integrations/odsign', '/odsignx', '/teams'])
      expect(adminAppOf(`/superadmin${path}`), path).toBe('orvya');
    for (const path of ['/odsign', '/odsign/accounts/7'])
      expect(adminAppOf(`/superadmin${path}`), path).toBe('odsign');
  });
});

describe('o que cada pessoa vê', () => {
  it('em Dashboard, o servidor fica com a Operação e a equipe, com Clientes', () => {
    expect(labels('general', user(['CLIENTS']))).toEqual(['Contas', 'Equipe']);
    expect(labels('general', user(['BILLING']))).toEqual(['Cobranças']);
    expect(labels('general', user(['PLATFORM']))).toEqual(['Integrações', 'Atividades']);
    expect(labels('general', user(['OPERATIONS']))).toEqual(['Início', 'Integrações', 'Servidor']);
    expect(labels('general', user([]))).toEqual([]);
  });

  it('no Orvya, só as páginas da área dela', () => {
    const clients = ['Início', 'Contas e usuários', 'Aquisição', 'Orvya IA'];
    expect(labels('orvya', user(['CLIENTS']))).toEqual(clients);
    expect(labels('orvya', user(['CLIENTS'], { platformRole: 'SUPPORT' }))).toEqual(clients);
    expect(labels('orvya', user(['BILLING']))).toEqual(['Início', 'Planos', 'Cobranças']);
    expect(labels('orvya', user(['PLATFORM']))).toEqual([
      'Início',
      'Aquisição',
      'Integrações',
      'Atividades',
      'Configurações',
    ]);
    expect(labels('orvya', user(['OPERATIONS']))).toEqual([
      'Início',
      'Integrações',
      'Repositório',
      'Sistema',
      'Configurações',
    ]);
    expect(labels('orvya', user([]))).toEqual(['Início']);
    expect(labels('orvya', full)).toEqual(ADMIN_NAV.map((entry) => entry.label));
  });

  it('no ODSign, soma a área daqui e o módulo de lá', () => {
    expect(labels('odsign', full)).toEqual(ODSIGN_NAV.map((entry) => entry.label));
    expect(labels('odsign', user(['CLIENTS']))).toEqual(['Contas e usuários']);
    expect(labels('odsign', user(['BILLING']))).toEqual(['Aquisição', 'Planos', 'Cobranças']);
    expect(labels('odsign', user(['OPERATIONS']))).toEqual(['Sistema', 'Configurações']);
    expect(labels('odsign', user([]))).toEqual([]);
    // Sem módulo lá (ou ainda sem a conta ligada), só o Início, que diz o que falta.
    expect(labels('odsign', full, { modules: [] })).toEqual(['Início']);
  });

  it('o padrão vê o menu completo mesmo com uma lista de áreas inconsistente', () => {
    const primary = user(['CLIENTS'], { isPrimarySuperAdmin: true });
    expect(labels('orvya', primary)).toEqual(ADMIN_NAV.map((entry) => entry.label));
    expect(labels('odsign', primary)).toEqual(ODSIGN_NAV.map((entry) => entry.label));
  });

  it('a CLI só aparece para quem a tem ligada, com escrita na área Operação', () => {
    expect(labels('general', { ...full, cliAccess: true })).toEqual(GENERAL_NAV.map((entry) => entry.label));
    expect(labels('general', user(['OPERATIONS'], { cliAccess: true }))).toContain('CLI');
    for (const who of [
      full,
      user(['CLIENTS'], { cliAccess: true }),
      { ...full, platformRole: 'SUPPORT', cliAccess: true },
      user([], { isPrimarySuperAdmin: true }),
    ])
      expect(labels('general', who)).not.toContain('CLI');
  });

  it('o Repositório só aparece com a chave do servidor (desligado fora do desenvolvimento)', () => {
    for (const features of [{}, { gitPanel: false }, { reviews: true }] as Record<string, boolean>[])
      expect(labels('orvya', full, { features })).not.toContain('Repositório');
    expect(labels('orvya', full)).toContain('Repositório');
  });

  it('libera Integrações e Configurações para Plataforma ou Operação', () => {
    for (const label of ['Configurações', 'Integrações']) {
      expect(canOpen(user(['PLATFORM']), item(label)), label).toBe(true);
      expect(canOpen(user(['OPERATIONS']), item(label)), label).toBe(true);
      expect(canOpen(user(['BILLING']), item(label)), label).toBe(false);
      expect(canOpen(user(['CLIENTS']), item(label)), label).toBe(false);
    }
  });
});

describe('página aberta', () => {
  it('destaca o item nas abas e nos detalhes da área, e o Início só na página dele', () => {
    const accounts = item('Contas e usuários');
    for (const path of ['', '/offices/abc', '/users/abc'])
      expect(isNavItemActive(accounts, `/superadmin/accounts${path}`), path).toBe(true);
    expect(isNavItemActive(accounts, '/superadmin/plans')).toBe(false);
    expect(isNavItemActive(accounts, '/superadmin/accountsx')).toBe(false);
    expect(isNavItemActive(item('Integrações'), '/superadmin/integrations/courts/tribunais/tjsp')).toBe(true);
    expect(isNavItemActive(item('Cobranças'), '/superadmin/billing/invoices/i1')).toBe(true);
    for (const [app, path] of [
      ['general', '/superadmin'],
      ['orvya', '/superadmin/orvya'],
      ['odsign', '/superadmin/odsign'],
    ] as [AdminApp, string][]) {
      const home = item('Início', app);
      expect(isNavItemActive(home, path), path).toBe(true);
      expect(isNavItemActive(home, `${path}/`), path).toBe(true);
      expect(isNavItemActive(home, `${path}/accounts`), path).toBe(false);
    }
  });

  it('marca a página do submenu pela aba do endereço e, sem ela, a primeira', () => {
    const plans = item('Planos').children!;
    expect(activeChild(plans, '/superadmin/plans', '')?.label).toBe('Lista de planos');
    expect(activeChild(plans, '/superadmin/plans', '?tab=coupons&q=x')?.label).toBe('Cupons');
    expect(activeChild(plans, '/superadmin/plans/abc', '')).toBeUndefined();
    const ods = item('Planos', 'odsign').children!;
    expect(activeChild(ods, '/superadmin/odsign/plans/usage', '')?.label).toBe('Pague pelo uso');
    const people = item('Contas e usuários', 'odsign').children!;
    expect(activeChild(people, '/superadmin/odsign/accounts/7', '')?.label).toBe('Contas');
    expect(activeChild(people, '/superadmin/odsign/accounts/users/7', '')?.label).toBe('Usuários');
  });
});

describe('submenus', () => {
  it('nas Configurações, só as abas das áreas da pessoa', () => {
    const tabs = (app: AdminApp, areas: PlatformArea[]) =>
      open(app, user(areas))
        .find((entry) => entry.label === 'Configurações')
        ?.children?.map((child) => child.label);
    expect(tabs('orvya', ['OPERATIONS'])).toEqual(['Segurança', 'Manutenção']);
    expect(tabs('orvya', ['PLATFORM'])).toEqual(['Cadastro', 'Comunicação']);
    expect(tabs('odsign', ['OPERATIONS'])).toEqual(['Manutenção']);
    expect(tabs('odsign', ['PLATFORM'])).toEqual([
      'Cadastro',
      'Comunicação',
      'Aplicativo',
      'Apps do celular',
    ]);
    expect(tabs('orvya', ['CLIENTS'])).toBeUndefined();
  });

  it('em Planos, os convênios ficam com quem também tem a área Clientes', () => {
    const tabs = (areas: PlatformArea[]) =>
      open('orvya', user(areas))
        .find((entry) => entry.label === 'Planos')
        ?.children?.map((child) => child.label);
    expect(tabs(['BILLING'])).toEqual(['Lista de planos', 'Funções', 'Cupons', 'Adicionais']);
    expect(tabs(['BILLING', 'CLIENTS'])).toContain('Convênios');
  });

  it('quem não abre a primeira página do destino entra pela que pode, e o destino continua marcado', () => {
    const [people] = open('odsign', user(['CLIENTS']), { modules: ['users'] });
    expect(people.to).toBe('/superadmin/odsign/accounts/users');
    expect(people.children?.map((child) => child.label)).toEqual(['Usuários']);
    expect(isNavItemActive(people, '/superadmin/odsign/accounts/users/3')).toBe(true);
  });
});

describe('busca de páginas', () => {
  it('encontra por sinônimos, sem acento, e respeita a área', () => {
    const find = (search: string, who = full) => labels('orvya', who, { search });
    expect(find('usuários')).toEqual(['Contas e usuários']);
    expect(find('webhook')).toEqual(['Cobranças']);
    expect(find('auditoria')).toEqual(['Atividades']);
    expect(find('copilot')).toEqual(['Orvya IA']);
    expect(find('commit')).toEqual(['Repositório']);
    expect(find('multa')).toEqual(['Cobranças']);
    expect(find('reiniciar')).toEqual(['Sistema']);
    expect(find('central de ajuda')).toEqual(['Configurações']);
    expect(find('configuracoes')).toEqual(['Configurações']);
    expect(find('  CUPONS ')).toEqual(['Planos']);
    expect(find('cupons', user(['BILLING']))).toEqual(['Planos']);
    expect(find('cupons', user(['CLIENTS']))).toEqual([]);
    expect(labels('odsign', full, { search: 'cupons' })).toEqual(['Planos']);
    expect(labels('general', full, { search: 'dns' })).toEqual(['Servidor']);
    // Páginas retiradas do painel não voltam pela busca.
    for (const removed of ['banco de dados', 'terminal', 'servidores', 'docker', 'atendimento', 'whatsapp'])
      expect(find(removed), removed).toEqual([]);
  });
});
