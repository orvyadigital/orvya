/** Endereços do ODSign no console e a tradução dos links que vêm dele (`/superadmin/...` do app de lá). */
export const ODSIGN = '/superadmin/odsign';

const withQuery = (path: string, query?: Record<string, string | number | null | undefined>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(query ?? {}))
    if (v !== null && v !== undefined && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `${path}?${s}` : path;
};

type Q = Record<string, string | number | null | undefined>;
export type OdsSettingsTab = 'signup' | 'communication' | 'app' | 'mobile' | 'maintenance';
export const odsPath = {
  home: () => ODSIGN,
  accounts: (query?: Q) => withQuery(`${ODSIGN}/accounts`, query),
  account: (id: number | string, tab?: string) => withQuery(`${ODSIGN}/accounts/${id}`, { tab }),
  users: (query?: Q) => withQuery(`${ODSIGN}/accounts/users`, query),
  user: (id: number | string, tab?: string) => withQuery(`${ODSIGN}/accounts/users/${id}`, { tab }),
  links: (query?: Q) => withQuery(`${ODSIGN}/accounts/links`, query),
  /** A equipe do ODSign é uma aba da Equipe do console. */
  team: (query?: Q) => withQuery('/superadmin/team', { tab: 'odsign', ...query }),
  acquisition: (query?: Q) => withQuery(`${ODSIGN}/acquisition`, query),
  plans: (query?: Q) => withQuery(`${ODSIGN}/plans`, query),
  functions: () => `${ODSIGN}/plans/functions`,
  coupons: (query?: Q) => withQuery(`${ODSIGN}/plans/coupons`, query),
  usagePrices: () => `${ODSIGN}/plans/usage`,
  partners: (query?: Q) => withQuery(`${ODSIGN}/plans/partners`, query),
  billing: (query?: Q) => withQuery(`${ODSIGN}/billing`, query),
  integrations: (query?: Q) => withQuery(`${ODSIGN}/integrations`, query),
  support: () => `${ODSIGN}/integrations/support`,
  whatsapp: (query?: Q) => withQuery(`${ODSIGN}/integrations/whatsapp`, query),
  sms: (query?: Q) => withQuery(`${ODSIGN}/integrations/sms`, query),
  activity: (query?: Q) => withQuery(`${ODSIGN}/activity`, query),
  system: (query?: Q) => withQuery(`${ODSIGN}/system`, query),
  settings: (tab?: OdsSettingsTab) => withQuery(`${ODSIGN}/settings`, { tab }),
};

/** Começo do caminho no ODSign → página do console, do mais específico ao mais geral. */
const MAP: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^\/superadmin\/?$/, odsPath.home],
  [/^\/superadmin\/(dashboard|sistema)/, () => odsPath.system()],
  [/^\/superadmin\/contas\/(\d+)/, (m) => odsPath.account(m[1])],
  [/^\/superadmin\/contas/, () => odsPath.accounts()],
  [/^\/superadmin\/usuarios\/(\d+)/, (m) => odsPath.user(m[1])],
  [/^\/superadmin\/usuarios/, () => odsPath.users()],
  [/^\/superadmin\/links-curtos/, () => odsPath.links()],
  [/^\/superadmin\/equipe/, () => odsPath.team()],
  [/^\/superadmin\/planos\/uso/, odsPath.usagePrices],
  [/^\/superadmin\/planos\/cupons/, () => odsPath.coupons()],
  [/^\/superadmin\/planos\/parceiros/, () => odsPath.partners()],
  [/^\/superadmin\/planos/, () => odsPath.plans()],
  [/^\/superadmin\/cobrancas/, () => odsPath.billing()],
  [/^\/superadmin\/origem/, () => odsPath.acquisition()],
  [/^\/superadmin\/funcionalidades/, odsPath.functions],
  [/^\/superadmin\/atendimento/, odsPath.support],
  [/^\/superadmin\/integracoes/, () => odsPath.integrations()],
  [/^\/superadmin\/whatsapp/, () => odsPath.whatsapp()],
  [/^\/superadmin\/sms/, () => odsPath.sms()],
  [/^\/superadmin\/atividades/, () => odsPath.activity()],
  // O nome do host e o DNS são do servidor, que é o mesmo dos dois apps.
  [/^\/superadmin\/configuracoes\/vps/, () => '/superadmin/server'],
  [/^\/superadmin\/configuracoes\/apps/, () => odsPath.settings('mobile')],
  [/^\/superadmin\/configuracoes/, () => odsPath.settings()],
];

/** Link que o ODSign mandou → página do console, com a mesma consulta; null quando não há página aqui. */
export function fromOdsign(href: string | null | undefined): string | null {
  if (!href) return null;
  const url = new URL(href, 'https://odsign.invalid');
  for (const [pattern, to] of MAP) {
    const m = url.pathname.match(pattern);
    if (!m) continue;
    const [path, own] = to(m).split('?');
    const query = [own, url.search.slice(1)].filter(Boolean).join('&');
    return `${path}${query ? `?${query}` : ''}${url.hash}`;
  }
  return null;
}
