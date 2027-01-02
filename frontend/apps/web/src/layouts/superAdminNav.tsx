import type { JSX } from 'react';
import {
  Building2Icon,
  HistoryIcon,
  LayersIcon,
  PlugIcon,
  ReceiptTextIcon,
  SettingsIcon,
  TerminalIcon,
  Merge,
} from '@orvya/ui/icons';
import {
  hasPlatformArea,
  hasPlatformPermission,
  platformAreasForPage,
  type PlatformAccess,
  type PlatformArea,
  type PlatformPermission,
} from '@orvya/shared';
import { fold } from '@orvya/shared/whatsapp';
import { Icon, type IconName } from '@orvya/ui';

/**
 * Menu do painel: fonte única do menu lateral e da busca por páginas do cabeçalho. As áreas exigidas por página
 * continuam em `platformAreasForPage` (mesma regra da guarda de rota); as rotas, em `modules/superadmin/routes.tsx`.
 */
export interface AdminNavItem {
  to: string;
  label: string;
  icon: JSX.Element;
  /** Termos alternativos usados na busca do cabeçalho. */
  keywords?: string;
  perm?: PlatformPermission;
  /** Basta uma destas áreas (a página mostra só as seções que a API liberar). */
  areasAny?: PlatformArea[];
  /** Só aparece com esta chave ligada em `features` do /auth/me (o servidor publica quando a tela já existe nele). */
  feature?: string;
  /** Páginas do ODSign: só aparece para quem tem um destes módulos lá. */
  modules?: string[];
  /** Começo do endereço da área, quando `to` é uma subpágina (quem não abre a primeira entra pela que pode). */
  base?: string;
  /** Só aparece para quem tem a CLI ligada (`cliAccess` no /auth/me). */
  cli?: boolean;
  end?: boolean;
  /** Assunto do destino: dá a ordem do menu e aparece ao lado do nome na busca; o menu lateral não mostra. */
  group?: AdminNavGroup;
  /** Páginas e abas do destino, no submenu que abre e fecha. A primeira é a do próprio endereço do destino. */
  children?: AdminNavChild[];
}

/** Uma página ou aba no submenu. Sem `areasAny` nem `modules`, vale o acesso do destino. */
export interface AdminNavChild {
  to: string;
  label: string;
  icon: IconName;
  areasAny?: PlatformArea[];
  modules?: string[];
}

/**
 * O que o console mostra: o servidor e os dois apps juntos, só o Orvya ou só o ODSign (docs/modulos/console-odsign.md).
 */
export type AdminApp = 'general' | 'orvya' | 'odsign';
export const ADMIN_APPS: { key: AdminApp; label: string; to: string }[] = [
  { key: 'general', label: 'Dashboard', to: '/superadmin' },
  { key: 'orvya', label: 'Orvya', to: '/superadmin/orvya' },
  { key: 'odsign', label: 'ODSign', to: '/superadmin/odsign' },
];
/** Vem do endereço da página, então o link e o voltar do navegador abrem o mesmo. */
export const adminAppOf = (pathname: string): AdminApp =>
  /^\/superadmin\/odsign(\/|$)/.test(pathname)
    ? 'odsign'
    : /^\/superadmin\/?$|^\/superadmin\/(geral|server|cli|team|profile)(\/|$)/.test(pathname)
      ? 'general'
      : 'orvya';

/** Assuntos dos destinos, na ordem do menu, depois do Início. O menu lateral não mostra estes nomes. */
export const ADMIN_NAV_GROUPS = ['Clientes', 'Comercial', 'Plataforma'] as const;
export type AdminNavGroup = (typeof ADMIN_NAV_GROUPS)[number];

const SA = '/superadmin';
/** Abas guardadas no endereço (`?tab=`): a primeira é a página sem a consulta. */
const tabs = (
  to: string,
  items: [tab: string, label: string, icon: IconName, areasAny?: PlatformArea[]][],
): AdminNavChild[] =>
  items.map(([tab, label, icon, areasAny]) => ({ to: tab ? `${to}?tab=${tab}` : to, label, icon, areasAny }));

/**
 * Os três menus seguem o mesmo molde (31/12/2026, pedido do dono): o Início sozinho no topo e os demais nos mesmos grupos, na
 * mesma ordem, com o mesmo nome e o mesmo ícone. O que só um dos apps tem entra no grupo do assunto. O que é do servidor ou da
 * equipe, e não de um app, fica em Dashboard.
 */
const ICON = {
  home: <Icon name="home" />,
  accounts: <Building2Icon />,
  acquisition: <Icon name="bullseye-pointer" />,
  plans: <LayersIcon />,
  billing: <ReceiptTextIcon />,
  integrations: <PlugIcon />,
  activity: <HistoryIcon />,
  system: <Icon name="monitor-heart-rate" />,
  settings: <SettingsIcon />,
};

const GE = `${SA}/geral`;
/** O servidor, a equipe e o que os dois apps têm em comum. */
export const GENERAL_NAV: AdminNavItem[] = [
  {
    to: SA,
    label: 'Início',
    icon: ICON.home,
    end: true,
    areasAny: ['OPERATIONS'],
    keywords: 'início visão geral servidor vps funcionamento serviços erros correções filas memória disco',
  },
  {
    to: `${GE}/accounts`,
    label: 'Contas',
    group: 'Clientes',
    icon: ICON.accounts,
    keywords: 'clientes escritórios dos dois apps',
  },
  {
    to: `${GE}/billing`,
    label: 'Cobranças',
    group: 'Comercial',
    icon: ICON.billing,
    keywords: 'faturas dos dois apps receita',
  },
  {
    to: `${GE}/integrations`,
    label: 'Integrações',
    group: 'Plataforma',
    icon: ICON.integrations,
    areasAny: ['PLATFORM', 'OPERATIONS'],
    keywords: 'serviços externos dos dois apps',
  },
  {
    to: `${GE}/activity`,
    label: 'Atividades',
    group: 'Plataforma',
    icon: ICON.activity,
    keywords: 'auditoria histórico quem alterou dos dois apps',
  },
  {
    to: `${SA}/server`,
    label: 'Servidor',
    group: 'Plataforma',
    icon: <Icon name="server" />,
    keywords: 'vps nome do host dns ip endereço sistema operacional rede',
  },
  {
    to: `${SA}/cli`,
    label: 'CLI',
    group: 'Plataforma',
    icon: <TerminalIcon />,
    perm: 'platform.ops.write',
    cli: true,
    keywords: 'terminal root servidor console shell comandos arquivos',
  },
  {
    to: `${SA}/team`,
    label: 'Equipe',
    group: 'Plataforma',
    icon: <Icon name="users" />,
    keywords: 'superadmin administradores acessos permissões áreas módulos suporte',
    children: tabs(`${SA}/team`, [
      ['', 'Console e Orvya', 'computer'],
      ['odsign', 'ODSign', 'odsign'],
    ]),
  },
];

export const ADMIN_NAV: AdminNavItem[] = [
  {
    to: `${SA}/orvya`,
    label: 'Início',
    icon: ICON.home,
    end: true,
    keywords: 'início visão geral indicadores atenção pendências',
  },
  {
    to: `${SA}/accounts`,
    label: 'Contas e usuários',
    group: 'Clientes',
    icon: ICON.accounts,
    keywords:
      'escritórios clientes contas usuários pessoas sessões membros exportações limites uso teste grátis estender renovar',
    children: tabs(`${SA}/accounts`, [
      ['', 'Escritórios', 'briefcase'],
      ['users', 'Usuários', 'users'],
    ]),
  },
  {
    to: `${SA}/acquisition`,
    label: 'Aquisição',
    group: 'Clientes',
    areasAny: ['CLIENTS', 'PLATFORM'],
    icon: ICON.acquisition,
    keywords:
      'origem campanha anúncio utm google ads meta microsoft funil conversão cadastro custo por cliente gasto marketing',
  },
  {
    to: `${SA}/captain`,
    label: 'Orvya IA',
    group: 'Clientes',
    areasAny: ['CLIENTS'],
    icon: <Icon name="captain" />,
    keywords:
      'ia inteligência artificial assistente copilot chave de api modelo escritórios respostas incluídas',
    children: tabs(`${SA}/captain`, [
      ['', 'Configurações da IA', 'sliders-h'],
      ['legal', 'Base jurídica', 'gavel'],
      ['tenants', 'App dos escritórios', 'desktop'],
    ]),
  },
  {
    to: `${SA}/plans`,
    label: 'Planos',
    group: 'Comercial',
    icon: ICON.plans,
    keywords: 'preços ciclos cupons descontos adicionais limites promoções funções recursos incluídos',
    children: tabs(`${SA}/plans`, [
      ['', 'Lista de planos', 'list-ul'],
      ['functions', 'Funções', 'bolt'],
      ['coupons', 'Cupons', 'tag'],
      ['addons', 'Adicionais', 'list-plus'],
      ['partners', 'Convênios', 'id-card', ['CLIENTS']],
    ]),
  },
  {
    to: `${SA}/billing`,
    label: 'Cobranças',
    group: 'Comercial',
    icon: ICON.billing,
    keywords:
      'faturas boletos pix assinaturas inadimplência conciliação conferência webhooks notificações de pagamento regras multa juros resultados receita',
    children: tabs(`${SA}/billing`, [
      ['', 'Faturas', 'file-alt'],
      ['subscriptions', 'Assinaturas', 'repeat'],
      ['dunning', 'Inadimplência', 'exclamation-triangle'],
      ['reconciliation', 'Conferência', 'check-double'],
      ['rules', 'Regras', 'clipboard-list'],
      ['results', 'Resultados', 'chart-line'],
    ]),
  },
  {
    to: `${SA}/integrations`,
    label: 'Integrações',
    group: 'Plataforma',
    icon: ICON.integrations,
    areasAny: ['PLATFORM', 'OPERATIONS'],
    keywords: 'asaas efí e-mail smtp armazenamento s3 google consultas judiciais jusbr djen captcha índices',
  },
  {
    to: `${SA}/repository`,
    label: 'Repositório',
    group: 'Plataforma',
    icon: <Merge />,
    feature: 'gitPanel',
    keywords: 'código commit envio pull repositório github git branch',
  },
  {
    to: `${SA}/activity`,
    label: 'Atividades',
    group: 'Plataforma',
    icon: ICON.activity,
    keywords: 'auditoria histórico alterações quem alterou log',
  },
  {
    to: `${SA}/system`,
    label: 'Sistema',
    group: 'Plataforma',
    icon: ICON.system,
    keywords: 'saúde serviços filas tarefas com falha erros versões cache reiniciar',
    children: tabs(`${SA}/system`, [
      ['', 'Visão geral', 'tachometer-alt'],
      ['versions', 'Versões', 'rocket-launch'],
    ]),
  },
  {
    to: `${SA}/settings`,
    label: 'Configurações',
    group: 'Plataforma',
    icon: ICON.settings,
    areasAny: ['PLATFORM', 'OPERATIONS'],
    keywords:
      'contato cadastro teste grátis avaliação segurança retenção comunicação avisos central de ajuda manutenção',
    children: tabs(`${SA}/settings`, [
      ['signup', 'Cadastro', 'user-plus', ['PLATFORM']],
      ['communication', 'Comunicação', 'bullhorn', ['PLATFORM']],
      ['security', 'Segurança', 'shield-check', ['OPERATIONS']],
      ['maintenance', 'Manutenção', 'wrench', ['OPERATIONS']],
    ]),
  },
];

const OD = `${SA}/odsign`;
/** Os módulos são os do Superadmin do ODSign (`modules` da conexão). */
export const ODSIGN_NAV: AdminNavItem[] = [
  {
    to: OD,
    label: 'Início',
    icon: ICON.home,
    end: true,
    areasAny: ['PLATFORM'],
    keywords: 'início hoje visão geral indicadores atenção pendências',
  },
  {
    to: `${OD}/accounts`,
    label: 'Contas e usuários',
    group: 'Clientes',
    icon: ICON.accounts,
    modules: ['accounts', 'users'],
    keywords:
      'clientes empresas suspender teste grátis estender excluir pessoas senha sessões bloquear acessar como encurtador endereço',
    children: [
      { to: `${OD}/accounts`, label: 'Contas', icon: 'briefcase', modules: ['accounts'] },
      { to: `${OD}/accounts/users`, label: 'Usuários', icon: 'users', modules: ['users'] },
      { to: `${OD}/accounts/links`, label: 'Links curtos', icon: 'link', modules: ['accounts'] },
    ],
  },
  {
    to: `${OD}/acquisition`,
    label: 'Aquisição',
    group: 'Clientes',
    icon: ICON.acquisition,
    modules: ['billing'],
    keywords: 'origem campanha anúncio cadastro conversão gasto marketing funil',
  },
  {
    to: `${OD}/plans`,
    label: 'Planos',
    group: 'Comercial',
    icon: ICON.plans,
    modules: ['plans'],
    keywords:
      'preços pague pelo uso cupons parceiros comissão funções funcionalidades recursos ligar desligar ajuste',
    children: [
      { to: `${OD}/plans`, label: 'Lista de planos', icon: 'list-ul' },
      { to: `${OD}/plans/functions`, label: 'Funções', icon: 'bolt' },
      { to: `${OD}/plans/coupons`, label: 'Cupons', icon: 'tag' },
      { to: `${OD}/plans/usage`, label: 'Pague pelo uso', icon: 'tachometer-alt' },
      { to: `${OD}/plans/partners`, label: 'Parceiros', icon: 'hand-holding-usd' },
    ],
  },
  {
    to: `${OD}/billing`,
    label: 'Cobranças',
    group: 'Comercial',
    icon: ICON.billing,
    modules: ['billing'],
    keywords: 'faturas assinaturas pix boleto inadimplência baixa receita uso lembretes',
    children: tabs(`${OD}/billing`, [
      ['', 'Faturas', 'file-alt'],
      ['subscriptions', 'Assinaturas', 'repeat'],
      ['settings', 'Inadimplência', 'exclamation-triangle'],
      ['usage', 'Pague pelo uso', 'tachometer-alt'],
      ['reminders', 'Lembretes por SMS', 'sms'],
    ]),
  },
  {
    to: `${OD}/integrations`,
    label: 'Integrações',
    group: 'Plataforma',
    icon: ICON.integrations,
    modules: ['integrations'],
    keywords:
      'asaas e-mail google microsoft apple selo certificado atendimento armazenamento whatsapp sms mensagens modelos campanhas número qr code meta',
    children: [
      { to: `${OD}/integrations`, label: 'Todas', icon: 'th-large' },
      { to: `${OD}/integrations/whatsapp`, label: 'WhatsApp', icon: 'whatsapp' },
      { to: `${OD}/integrations/sms`, label: 'SMS', icon: 'sms' },
    ],
  },
  {
    to: `${OD}/activity`,
    label: 'Atividades',
    group: 'Plataforma',
    icon: ICON.activity,
    modules: ['system'],
    keywords: 'auditoria histórico alterações quem alterou log',
  },
  {
    to: `${OD}/system`,
    label: 'Sistema',
    group: 'Plataforma',
    icon: ICON.system,
    modules: ['system'],
    keywords: 'saúde serviços filas tarefas com falha erros versões provas reiniciar',
    children: tabs(`${OD}/system`, [
      ['', 'Visão geral', 'tachometer-alt'],
      ['versions', 'Versões', 'rocket-launch'],
    ]),
  },
  {
    to: `${OD}/settings`,
    label: 'Configurações',
    group: 'Plataforma',
    icon: ICON.settings,
    areasAny: ['PLATFORM', 'OPERATIONS'],
    modules: ['system'],
    keywords:
      'nome logotipo favicon marca cadastro comunicação e-mails rodapé links curtos aplicativos iphone android manutenção',
    children: tabs(`${OD}/settings`, [
      ['signup', 'Cadastro', 'user-plus', ['PLATFORM']],
      ['communication', 'Comunicação', 'bullhorn', ['PLATFORM']],
      ['app', 'Aplicativo', 'palette', ['PLATFORM']],
      ['mobile', 'Apps do celular', 'mobile', ['PLATFORM']],
      ['maintenance', 'Manutenção', 'wrench', ['OPERATIONS']],
    ]),
  },
];
const NAV: Record<AdminApp, AdminNavItem[]> = {
  general: GENERAL_NAV,
  orvya: ADMIN_NAV,
  odsign: ODSIGN_NAV,
};

type AdminUser = PlatformAccess & { platformRole: string; cliAccess?: boolean };

const under = (to: string, pathname: string) => pathname === to || pathname.startsWith(`${to}/`);

/** O usuário pode abrir este destino? Mesma regra da guarda de rota, acrescida da permissão e das áreas do item. */
export function canOpen(
  user: AdminUser,
  destination: Pick<AdminNavItem, 'to' | 'perm' | 'areasAny' | 'cli'>,
) {
  return (
    platformAreasForPage(destination.to).every((area) => hasPlatformArea(user, area)) &&
    (!destination.areasAny || destination.areasAny.some((area) => hasPlatformArea(user, area))) &&
    (!destination.cli || user.cliAccess === true) &&
    (!destination.perm || hasPlatformPermission(user.platformRole, destination.perm, user))
  );
}

/**
 * Itens do menu visíveis para o usuário, com as páginas do submenu que ele abre; com `search`, só os que correspondem ao termo.
 * Item com `feature` só aparece com a chave ligada (`true`) em `features`: sem ela, o servidor ainda não tem a tela.
 */
export function visibleNav(
  user: AdminUser,
  search = '',
  features: Record<string, boolean> = {},
  app: AdminApp = 'orvya',
  modules: readonly string[] = [],
): AdminNavItem[] {
  const term = fold(search.trim());
  const has = (needed?: string[]) => !needed || needed.some((module) => modules.includes(module));
  return NAV[app]
    .filter(
      (item) =>
        has(item.modules) &&
        canOpen(user, item) &&
        (!item.feature || features[item.feature] === true) &&
        (!term || fold(`${item.label} ${item.keywords ?? ''}`).includes(term)),
    )
    .map((item) => {
      if (!item.children) return item;
      const children = item.children.filter(
        (child) =>
          has(child.modules) &&
          (!child.areasAny || child.areasAny.some((area) => hasPlatformArea(user, area))),
      );
      // Sem acesso à primeira página, que é a do próprio destino, ele leva à primeira que a pessoa abre.
      const first = children[0];
      return first && first !== item.children[0] && !first.to.includes('?')
        ? { ...item, children, base: item.to, to: first.to }
        : { ...item, children };
    });
}

/** O item do menu corresponde à página atual (inclusive detalhes e abas). */
export function isNavItemActive(item: AdminNavItem, pathname: string) {
  return item.end ? pathname.replace(/\/$/, '') === item.to : under(item.base ?? item.to, pathname);
}

/**
 * A página do submenu que está aberta: a do endereço e da aba; na lista sem aba no endereço, a primeira. No detalhe (uma conta,
 * uma pessoa), a lista de onde ele vem, quando ela tem endereço próprio.
 */
export function activeChild(children: AdminNavChild[], pathname: string, search: string) {
  const tab = new URLSearchParams(search).get('tab');
  const path = pathname.replace(/\/$/, '');
  const here = children.filter((child) => child.to.split('?')[0] === path);
  const byPath = children.filter((child) => !child.to.includes('?'));
  return (
    here.find((child) => tab && child.to.endsWith(`?tab=${tab}`)) ??
    here[0] ??
    (byPath.length === children.length
      ? byPath.filter((child) => under(child.to, path)).sort((a, b) => b.to.length - a.to.length)[0]
      : undefined)
  );
}
