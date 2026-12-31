import { CRM_PAGES } from '@/modules/crm/pages';

/*
 * Organização do menu lateral de cada pessoa (31/12/2026, pedido do dono): os itens fixados, um depois do outro e sem grupos,
 * e o que ela desafixou, que segue no "Mais". Fica em `preferences.navigation`, na conta.
 * O Início não entra aqui: é sempre o primeiro.
 */

/** Quadros de um tipo só (`crm/{slug}`): ficam no "Mais" e podem ser fixados (31/12/2026, pedido do dono). */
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

export interface NavLayout {
  top: NavKey[];
  hidden: NavKey[];
}
/** Lugar de um item: `top` (fixado no menu) ou `hidden` (só no "Mais"). */
export type NavPlace = keyof NavLayout;

/**
 * Todas as páginas, cada uma no assunto da função dela (31/12/2026, pedido do dono): são os assuntos do "Mais" e, em
 * sequência, a ordem do menu padrão.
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

/** O menu padrão de todas as contas: os itens mais usados fixados, na sequência dos assuntos. */
export const DEFAULT_NAV: NavLayout = {
  top: NAV_CATALOG.flatMap(({ items }) => items).filter((key) => !UNPINNED.includes(key)),
  hidden: UNPINNED,
};

const isKey = (value: unknown): value is NavKey => NAV_KEYS.includes(value as NavKey);
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/**
 * O menu da pessoa: a escolha gravada, sem repetidos nem itens que saíram do app, ou o padrão. Quem tinha grupos vê os itens
 * deles na mesma ordem, depois dos que estavam soltos. Item novo entra no fim do lugar dele.
 */
export function resolveNav(saved: unknown): NavLayout {
  if (!saved || typeof saved !== 'object') return DEFAULT_NAV;
  const { top, groups, hidden } = saved as { top?: unknown; groups?: unknown; hidden?: unknown };
  const seen = new Set<NavKey>();
  const take = (value: unknown) =>
    list(value)
      .filter(isKey)
      .filter((key) => !seen.has(key) && !!seen.add(key));
  const grouped = list(groups).flatMap((group) => list((group as { items?: unknown } | null)?.items));
  const nav: NavLayout = { top: take([...list(top), ...grouped]), hidden: take(hidden) };
  for (const key of NAV_KEYS) if (!seen.has(key)) nav[placeOf(DEFAULT_NAV, key)].push(key);
  return nav;
}

export const placeOf = (nav: NavLayout, key: NavKey): NavPlace => (nav.top.includes(key) ? 'top' : 'hidden');

/** Leva o item para o lugar, na posição `index` (no fim, sem ela), contada já sem ele. */
export function placeItem(nav: NavLayout, key: NavKey, place: NavPlace, index?: number): NavLayout {
  const without = (items: NavKey[]) => items.filter((item) => item !== key);
  const next: NavLayout = { top: without(nav.top), hidden: without(nav.hidden) };
  next[place].splice(index ?? next[place].length, 0, key);
  return next;
}

/** Solta o item arrastado sobre outro: descendo na mesma lista, fica depois dele; nos demais casos, antes. */
export function dropItem(nav: NavLayout, key: NavKey, over: NavKey): NavLayout {
  if (key === over) return nav;
  const place = placeOf(nav, over);
  const items = nav[place];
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
  const items = nav[placeOf(nav, key)].filter((item) => item === key || shown(item));
  return items[items.indexOf(key) + step];
}

/** Fixa o item no fim do menu. Com o CRM fixado, o subitem fica logo depois dele e dos outros subitens já fixados ali. */
export function pinItem(nav: NavLayout, key: NavKey): NavLayout {
  if (!isSubKey(key) || placeOf(nav, 'crm') === 'hidden') return placeItem(nav, key, 'top');
  const items = nav.top.filter((item) => item !== key);
  let index = items.indexOf('crm') + 1;
  while (index < items.length && isSubKey(items[index])) index += 1;
  return placeItem(nav, key, 'top', index);
}
