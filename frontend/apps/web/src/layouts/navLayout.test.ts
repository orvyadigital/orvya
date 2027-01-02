import { expect, it } from 'vitest';
import {
  configKey,
  DEFAULT_NAV,
  dropItem,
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

it('os quadros de um tipo só saíram do menu, também para quem os tinha fixado', () => {
  const nav = resolveNav({ top: ['crm', 'crm/prazos'], hidden: ['crm/tarefas'] });
  expect(all(nav).filter((key) => key.startsWith('crm/'))).toEqual([]);
});

it('as partes das Configurações só entram fixadas: depois delas, se estiverem no menu, ou no fim', () => {
  const office = configKey('office');
  const users = configKey('access');
  const nav = pinItem(DEFAULT_NAV, users);
  expect(nav.top.at(-1)).toBe('config/access');
  expect(resolveNav(nav)).toEqual(nav);
  // Desafixada, sai da escolha gravada e volta a existir só na lista das Configurações.
  expect(placeItem(nav, users, 'hidden')).toEqual(DEFAULT_NAV);
  expect(resolveNav({ top: [], hidden: [users] }).hidden).not.toContain(users);
  const pinned = pinItem(pinItem(placeItem(DEFAULT_NAV, 'settings', 'top', 0), office), users);
  expect(pinned.top.slice(0, 4)).toEqual(['settings', office, users, 'calendar']);
});

it('a fixação de antes de cada seção virar um item do menu continua valendo', () => {
  const nav = resolveNav({ top: ['config/access/users', 'config/captain', 'config/tables'], hidden: [] });
  expect(nav.top.filter((key) => key.startsWith('config/'))).toEqual([
    'config/access',
    'config/captain/features',
    'config/tables/events',
  ]);
});

it('o vizinho pula o que a pessoa não vê', () => {
  expect(neighbor(DEFAULT_NAV, 'matters', 1, (key) => key !== 'publications')).toBe('signatures');
  expect(neighbor(DEFAULT_NAV, 'calendar', -1, () => true)).toBeUndefined();
});
