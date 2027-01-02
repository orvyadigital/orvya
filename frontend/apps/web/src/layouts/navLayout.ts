/*
 * Organização do menu lateral de cada pessoa (31/12/2026, pedido do dono): os itens fixados, um depois do outro e sem grupos,
 * e o que ela desafixou, que segue no "Mais". Fica em `preferences.navigation`, na conta.
 * O Início não entra aqui: é sempre o primeiro. As partes das Configurações só entram quando fixadas.
 */

/**
 * Itens das Configurações (`config/{chave do item}`, em modules/admin/adminTabs.tsx): podem ser fixados pelo menu delas
 * (01/01/2027, pedido do dono). Desafixados, saem da escolha gravada: continuam só lá.
 */
export type NavConfigKey = `config/${string}`;
export const configKey = (item: string): NavConfigKey => `config/${item}`;
export const isConfigKey = (key: string): key is NavConfigKey => /^config\/[\w/-]{1,33}$/.test(key);

/**
 * Todas as páginas, na sequência do "Mais" e do menu padrão. Os quadros de um tipo só (Audiências, Prazos, Tarefas e Eventos)
 * saíram do menu (02/01/2027, pedido do dono): continuam no endereço deles, e quem os tinha fixado deixa de vê-los.
 */
const ALL_KEYS = [
  'calendar',
  'crm',
  'inbox',
  'contacts',
  'consultations',
  'matters',
  'publications',
  'signatures',
  'documents',
  'calculations',
  'charges',
  'financial',
  'reports',
  'settings',
] as const;
export type NavKey = (typeof ALL_KEYS)[number] | NavConfigKey;
export const NAV_KEYS: readonly NavKey[] = ALL_KEYS;

export interface NavLayout {
  top: NavKey[];
  hidden: NavKey[];
}
/** Lugar de um item: `top` (fixado no menu) ou `hidden` (só no "Mais"). */
export type NavPlace = keyof NavLayout;

/** Os menos usados no dia a dia começam só no "Mais". */
const UNPINNED: NavKey[] = ['documents', 'calculations', 'reports', 'settings', 'consultations'];

/** O menu padrão de todas as contas: os itens mais usados fixados, na mesma sequência. */
export const DEFAULT_NAV: NavLayout = {
  top: NAV_KEYS.filter((key) => !UNPINNED.includes(key)),
  hidden: UNPINNED,
};

/** Fixações de antes de cada seção virar um item do menu das Configurações (02/01/2027). */
const RENAMED: Record<string, NavConfigKey> = {
  'config/access/users': 'config/access',
  'config/captain': 'config/captain/features',
  'config/tables': 'config/tables/events',
};

const isKey = (value: unknown): value is NavKey =>
  NAV_KEYS.includes(value as NavKey) || (typeof value === 'string' && isConfigKey(value));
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
      .map((key) => RENAMED[key as string] ?? key)
      .filter(isKey)
      .filter((key) => !seen.has(key) && !!seen.add(key));
  const grouped = list(groups).flatMap((group) => list((group as { items?: unknown } | null)?.items));
  const nav: NavLayout = {
    top: take([...list(top), ...grouped]),
    hidden: take(hidden).filter((key) => !isConfigKey(key)),
  };
  for (const key of NAV_KEYS) if (!seen.has(key)) nav[placeOf(DEFAULT_NAV, key)].push(key);
  return nav;
}

export const placeOf = (nav: NavLayout, key: NavKey): NavPlace => (nav.top.includes(key) ? 'top' : 'hidden');

/** Leva o item para o lugar, na posição `index` (no fim, sem ela), contada já sem ele. Parte das Configurações só existe fixada. */
export function placeItem(nav: NavLayout, key: NavKey, place: NavPlace, index?: number): NavLayout {
  const without = (items: NavKey[]) => items.filter((item) => item !== key);
  const next: NavLayout = { top: without(nav.top), hidden: without(nav.hidden) };
  if (place === 'hidden' && isConfigKey(key)) return next;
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

/** Fixa o item no fim do menu. Com as Configurações fixadas, a parte delas fica logo depois, e das outras já fixadas ali. */
export function pinItem(nav: NavLayout, key: NavKey): NavLayout {
  if (!isConfigKey(key) || placeOf(nav, 'settings') === 'hidden') return placeItem(nav, key, 'top');
  const items = nav.top.filter((item) => item !== key);
  let index = items.indexOf('settings') + 1;
  while (index < items.length && isConfigKey(items[index])) index += 1;
  return placeItem(nav, key, 'top', index);
}
