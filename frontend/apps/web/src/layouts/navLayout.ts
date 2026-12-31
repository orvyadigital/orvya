import { CRM_PAGES } from '@/modules/crm/pages';

/*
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

/**
 * Todas as páginas, cada uma no grupo da função dela (31/12/2026, pedido do dono): são os assuntos do "Mais" e o lugar para
 * onde o item vai ao ser fixado.
 */
export const NAV_CATALOG: { id: string; name: string; items: NavKey[] }[] = [
  {
    id: 'atividades',
    name: 'Atividades',
    items: ['calendar', 'crm', 'crm/audiencias', 'crm/prazos', 'crm/tarefas', 'crm/eventos'],
  },
  { id: 'clientes', name: 'Clientes', items: ['inbox', 'contacts', 'consultations'] },
  {
    id: 'juridico',
    name: 'Jurídico',
    items: ['matters', 'publications', 'signatures', 'documents', 'calculations'],
  },
  { id: 'financas', name: 'Finanças', items: ['charges', 'financial'] },
  { id: 'gestao', name: 'Gestão', items: ['reports', 'settings'] },
];

/** Os menos usados no dia a dia começam só no "Mais". */
const UNPINNED: NavKey[] = [
  'crm/audiencias',
  'crm/prazos',
  'crm/tarefas',
  'crm/eventos',
  'documents',
  'calculations',
  'reports',
  'settings',
  'consultations',
];

/** O menu padrão de todas as contas: tudo em grupos, com os itens mais usados fixados. */
export const DEFAULT_NAV: NavLayout = {
  top: [],
  groups: NAV_CATALOG.map(({ id, name, items }) => ({
    id,
    name,
    items: items.filter((key) => !UNPINNED.includes(key)),
  })),
  hidden: UNPINNED,
};

const isKey = (value: unknown): value is NavKey => NAV_KEYS.includes(value as NavKey);
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** Grupo da função do item. */
const homeOf = (key: NavKey) => NAV_CATALOG.find(({ items }) => items.includes(key))?.id;

/** O menu da pessoa: a escolha gravada, sem repetidos nem itens que saíram do app, ou o padrão. Item novo entra no lugar dele. */
export function resolveNav(saved: unknown): NavLayout {
  if (!saved || typeof saved !== 'object') return DEFAULT_NAV;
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
    if (DEFAULT_NAV.hidden.includes(key)) {
      nav.hidden.push(key);
      continue;
    }
    const home = homeOf(key);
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
 * Fixa o item no grupo da função dele, ou solto no topo quando o grupo não existe mais. Com o CRM fixado,
 * o subitem fica logo depois dele e dos outros subitens já fixados ali.
 */
export function pinItem(nav: NavLayout, key: NavKey): NavLayout {
  const place = placeOf(nav, 'crm');
  if (isSubKey(key) && place !== 'hidden') {
    const items = itemsOf(nav, place).filter((item) => item !== key);
    let index = items.indexOf('crm') + 1;
    while (index < items.length && isSubKey(items[index])) index += 1;
    return placeItem(nav, key, place, index);
  }
  const home = homeOf(key);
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
