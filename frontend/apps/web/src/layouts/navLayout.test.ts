import { expect, it } from 'vitest';
import {
  DEFAULT_NAV,
  dropItem,
  NAV_CATALOG,
  NAV_KEYS,
  neighbor,
  pinItem,
  placeItem,
  placeOf,
  resolveNav,
} from './navLayout';

const all = (nav: typeof DEFAULT_NAV) => [...nav.top, ...nav.hidden];

it('o padrão traz todos os itens, uma vez cada', () => {
  expect(all(DEFAULT_NAV).sort()).toEqual([...NAV_KEYS].sort());
  expect(NAV_CATALOG.flatMap(({ items }) => items).sort()).toEqual([...NAV_KEYS].sort());
  expect(resolveNav(null)).toBe(DEFAULT_NAV);
});

it('no padrão, os itens fixados ficam em sequência, sem grupos', () => {
  expect(DEFAULT_NAV.top).toEqual([
    'calendar',
    'crm',
    'inbox',
    'contacts',
    'matters',
    'publications',
    'signatures',
    'charges',
    'financial',
  ]);
});

it('quem tinha grupos vê os itens deles na mesma ordem, depois dos soltos', () => {
  const nav = resolveNav({
    top: ['matters', 'matters', 'antigo'],
    groups: [
      { id: 'financas', name: 'Dinheiro', closed: true, items: ['charges', 'matters'] },
      null,
      { id: 'g1', name: 'Favoritos', items: ['reports', 'contacts'] },
    ],
    hidden: ['calendar'],
  });
  expect(all(nav).sort()).toEqual([...NAV_KEYS].sort());
  expect(nav.top.slice(0, 4)).toEqual(['matters', 'charges', 'reports', 'contacts']);
  // O que não estava gravado entra no lugar padrão dele.
  expect(placeOf(nav, 'financial')).toBe('top');
  expect(placeOf(nav, 'documents')).toBe('hidden');
  expect(placeOf(nav, 'calendar')).toBe('hidden');
});

it('arrastar para baixo põe depois do item; para cima, antes', () => {
  const nav = { top: ['matters', 'publications', 'signatures'], hidden: [] } as typeof DEFAULT_NAV;
  expect(dropItem(nav, 'matters', 'signatures').top).toEqual(['publications', 'signatures', 'matters']);
  expect(dropItem(nav, 'signatures', 'matters').top).toEqual(['signatures', 'matters', 'publications']);
});

it('desafixa e fixa de volta no fim do menu, sem mudar o padrão', () => {
  const hidden = placeItem(DEFAULT_NAV, 'charges', 'hidden');
  expect(placeOf(hidden, 'charges')).toBe('hidden');
  expect(pinItem(hidden, 'charges').top.at(-1)).toBe('charges');
  expect(placeOf(DEFAULT_NAV, 'charges')).toBe('top');
});

it('com o CRM fixado, o subitem entra logo depois dele', () => {
  const nav = pinItem(pinItem(DEFAULT_NAV, 'crm/tarefas'), 'crm/eventos');
  expect(nav.top.slice(0, 5)).toEqual(['calendar', 'crm', 'crm/tarefas', 'crm/eventos', 'inbox']);
  expect(resolveNav(nav)).toEqual(nav);
  expect(pinItem(placeItem(DEFAULT_NAV, 'crm', 'hidden'), 'crm/tarefas').top.at(-1)).toBe('crm/tarefas');
});

it('o vizinho pula o que a pessoa não vê', () => {
  expect(neighbor(DEFAULT_NAV, 'matters', 1, (key) => key !== 'publications')).toBe('signatures');
  expect(neighbor(DEFAULT_NAV, 'calendar', -1, () => true)).toBeUndefined();
});
