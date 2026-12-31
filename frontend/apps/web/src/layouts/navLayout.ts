import { CRM_PAGES } from '@/modules/crm/pages';
import { isNewUser } from '@/modules/workspace/homeLayout';

/**
 * Organização do menu lateral de cada pessoa (31/12/2026, pedido do dono, no método do HubSpot): os itens fixados soltos no
 * topo, os grupos com nome próprio e o que ela desafixou, que segue no "Mais". Fica em `preferences.navigation`, na conta.
 * O Início não entra aqui: é sempre o primeiro.
 */
/** Subitens do CRM (`crm/{slug}`): cada um também pode ser fixado como item próprio (31/12/2026, pedido do dono). */
export type NavSubKey = `crm/${string}`;
export const NAV_SUBKEYS: NavSubKey[] = CRM_PAGES.map(({ slug }): NavSubKey => `crm/${slug}`);
export const isSubKey = (key: string): key is NavSubKey => key.startsWith('crm/');

const MAIN_KEYS = [
  'calendar',
  'inbox',
  'crm',
  'contacts',
  'matters',
  'consultations',
  'financial',
  'charges',
  'publications',
  'documents',
  'signatures',
  'calculations',
  'reports',
  'settings',
] as const;
export type NavKey = (typeof MAIN_KEYS)[number] | NavSubKey;
export const NAV_KEYS: readonly NavKey[] = [...MAIN_KEYS, ...NAV_SUBKEYS];

export interface NavGroup {
  id: string;
  name: string;
  closed?: boolean;
  items: NavKey[];
}
export interface NavLayout {
  top: NavKey[];
  groups: NavGroup[];
  hidden: NavKey[];
}
/** Lugar de um item: `top` (solto), `hidden` (só no "Mais") ou o `id` de um grupo. */
export type NavPlace = string;

export const GROUP_NAME_MAX = 40;
export const MAX_GROUPS = 12;

/** O padrão das contas anteriores e, no "Mais", os assuntos de todas as páginas. */
export const DEFAULT_NAV: NavLayout = {
  top: ['calendar', 'inbox', 'crm', 'contacts', 'matters', 'consultations'],
  groups: [
    { id: 'financas', name: 'Finanças', items: ['financial', 'charges'] },
    { id: 'juridico', name: 'Jurídico', items: ['publications', 'documents', 'signatures', 'calculations'] },
    { id: 'gestao', name: 'Gestão', items: ['reports', 'settings'] },
  ],
  hidden: [...NAV_SUBKEYS],
};

/** Contas criadas a partir daqui começam com o menu escolhido pelo dono (31/12/2026); as anteriores seguem com `DEFAULT_NAV`. */
const NEW_NAV_SINCE = Date.UTC(2026, 11, 31, 2);
const CRM_GROUP = 'crm';
const NEW_SUBKEYS: NavSubKey[] = ['crm/audiencias', 'crm/prazos', 'crm/tarefas'];
export const NEW_USER_NAV: NavLayout = {
  top: ['inbox', 'calendar'],
  groups: [
    { id: 'juridico', name: 'Jurídico', items: ['matters', 'contacts', 'publications'] },
    { id: 'financas', name: 'Finanças', items: ['financial', 'charges'] },
    { id: CRM_GROUP, name: 'CRM', items: [...NEW_SUBKEYS, 'consultations', 'signatures'] },
  ],
  hidden: [
    'reports',
    ...NAV_SUBKEYS.filter((key) => !NEW_SUBKEYS.includes(key)),
    'crm',
    'documents',
    'calculations',
    'settings',
  ],
};
/** O menu padrão da conta. */
export const defaultNav = (userId: string) => (isNewUser(userId, NEW_NAV_SINCE) ? NEW_USER_NAV : DEFAULT_NAV);

const isKey = (value: unknown): value is NavKey => NAV_KEYS.includes(value as NavKey);
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** Grupo em que o item fica no padrão; o subitem sem lugar próprio fica com os outros, no grupo do CRM. */
const homeOf = (base: NavLayout, key: NavKey) =>
  base.groups.find(({ id, items }) => items.includes(key) || (id === CRM_GROUP && isSubKey(key)))?.id;

/** O menu da pessoa: a escolha gravada, sem repetidos nem itens que saíram do app, ou o padrão. Item novo entra no lugar dele. */
export function resolveNav(saved: unknown, base = DEFAULT_NAV): NavLayout {
  if (!saved || typeof saved !== 'object') return base;
  const { top, groups, hidden } = saved as Partial<Record<keyof NavLayout, unknown>>;
  const seen = new Set<NavKey>();
  const take = (value: unknown) =>
    list(value)
      .filter(isKey)
      .filter((key) => !seen.has(key) && !!seen.add(key));
  const nav: NavLayout = {
    top: take(top),
    groups: list(groups).flatMap((value) => {
      const group = value as Partial<NavGroup> | null;
      if (!group || typeof group.id !== 'string' || typeof group.name !== 'string') return [];
      return [{ id: group.id, name: group.name, closed: group.closed === true, items: take(group.items) }];
    }),
    hidden: take(hidden),
  };
  for (const key of NAV_KEYS) {
    if (seen.has(key)) continue;
    if (isSubKey(key) || base.hidden.includes(key)) {
      nav.hidden.push(key);
      continue;
    }
    const home = homeOf(base, key);
    const group = nav.groups.find(({ id }) => id === home);
    (group?.items ?? nav.top).push(key);
  }
  return nav;
}

export const placeOf = (nav: NavLayout, key: NavKey): NavPlace =>
  nav.top.includes(key) ? 'top' : (nav.groups.find(({ items }) => items.includes(key))?.id ?? 'hidden');

export const itemsOf = (nav: NavLayout, place: NavPlace): NavKey[] =>
  place === 'top'
    ? nav.top
    : place === 'hidden'
      ? nav.hidden
      : (nav.groups.find(({ id }) => id === place)?.items ?? []);

const mapLists = (nav: NavLayout, fn: (items: NavKey[], place: NavPlace) => NavKey[]): NavLayout => ({
  top: fn(nav.top, 'top'),
  groups: nav.groups.map((group) => ({ ...group, items: fn(group.items, group.id) })),
  hidden: fn(nav.hidden, 'hidden'),
});

/** Leva o item para o lugar, na posição `index` (no fim, sem ela), contada já sem ele. */
export function placeItem(nav: NavLayout, key: NavKey, place: NavPlace, index?: number): NavLayout {
  const known = place === 'top' || place === 'hidden' || nav.groups.some(({ id }) => id === place);
  if (!known) return nav;
  return mapLists(nav, (items, here) => {
    const rest = items.filter((item) => item !== key);
    if (here !== place) return rest;
    rest.splice(index ?? rest.length, 0, key);
    return rest;
  });
}

/** Solta o item arrastado sobre outro: descendo na mesma lista, fica depois dele; nos demais casos, antes. */
export function dropItem(nav: NavLayout, key: NavKey, over: NavKey): NavLayout {
  if (key === over) return nav;
  const place = placeOf(nav, over);
  const items = itemsOf(nav, place);
  const down = items.includes(key) && items.indexOf(key) < items.indexOf(over);
  const index = items.filter((item) => item !== key).indexOf(over);
  return placeItem(nav, key, place, down ? index + 1 : index);
}

/** O vizinho de cima (-1) ou de baixo (1) entre os itens que a pessoa vê; `undefined` na ponta. */
export function neighbor(
  nav: NavLayout,
  key: NavKey,
  step: -1 | 1,
  shown: (key: NavKey) => boolean,
): NavKey | undefined {
  const items = itemsOf(nav, placeOf(nav, key)).filter((item) => item === key || shown(item));
  return items[items.indexOf(key) + step];
}

/**
 * Fixa o item de volta onde ele fica no padrão, ou solto no topo quando o grupo não existe mais. O subitem fica logo depois
 * do item dele e dos outros subitens já fixados ali.
 */
export function pinItem(nav: NavLayout, key: NavKey, base = DEFAULT_NAV): NavLayout {
  const place = placeOf(nav, 'crm');
  if (isSubKey(key) && place !== 'hidden') {
    const items = itemsOf(nav, place).filter((item) => item !== key);
    let index = items.indexOf('crm') + 1;
    while (index < items.length && isSubKey(items[index])) index += 1;
    return placeItem(nav, key, place, index);
  }
  const home = homeOf(base, key);
  return placeItem(nav, key, nav.groups.some(({ id }) => id === home) ? home! : 'top');
}

/** Cria o grupo no fim do menu, já com o item, quando ele vem de "Mover para". */
export function addGroup(nav: NavLayout, id: string, name: string, key?: NavKey): NavLayout {
  const next = { ...nav, groups: [...nav.groups, { id, name, items: [] }] };
  return key ? placeItem(next, key, id) : next;
}

export const updateGroup = (
  nav: NavLayout,
  id: string,
  change: Partial<Omit<NavGroup, 'id'>>,
): NavLayout => ({
  ...nav,
  groups: nav.groups.map((group) => (group.id === id ? { ...group, ...change } : group)),
});

/** Desfaz o grupo: os itens dele ficam soltos no topo, depois dos que já estavam lá. */
export const removeGroup = (nav: NavLayout, id: string): NavLayout => ({
  ...nav,
  top: [...nav.top, ...itemsOf(nav, id)],
  groups: nav.groups.filter((group) => group.id !== id),
});

export function moveGroup(nav: NavLayout, id: string, other: string): NavLayout {
  const groups = [...nav.groups];
  const from = groups.findIndex((group) => group.id === id);
  const to = groups.findIndex((group) => group.id === other);
  if (from < 0 || to < 0) return nav;
  [groups[from], groups[to]] = [groups[to], groups[from]];
  return { ...nav, groups };
}
