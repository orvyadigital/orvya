import { expect, it } from 'vitest';
import {
  addGroup,
  DEFAULT_NAV,
  defaultNav,
  dropItem,
  moveGroup,
  NAV_KEYS,
  neighbor,
  NEW_USER_NAV,
  pinItem,
  placeItem,
  placeOf,
  removeGroup,
  resolveNav,
} from './navLayout';

const all = (nav: typeof DEFAULT_NAV) => [...nav.top, ...nav.groups.flatMap((g) => g.items), ...nav.hidden];

it('o padrão traz todos os itens, uma vez cada', () => {
  expect(all(DEFAULT_NAV).sort()).toEqual([...NAV_KEYS].sort());
  expect(resolveNav(null)).toBe(DEFAULT_NAV);
});

it('a conta nova começa com o menu novo, e a anterior mantém o dela', () => {
  const id = (date: number) => `c${date.toString(36).padStart(8, '0')}${'0'.repeat(16)}`;
  expect(defaultNav(id(Date.UTC(2027, 0, 5)))).toBe(NEW_USER_NAV);
  expect(defaultNav(id(Date.UTC(2026, 11, 1)))).toBe(DEFAULT_NAV);
  expect(all(NEW_USER_NAV).sort()).toEqual([...NAV_KEYS].sort());
  // De volta ao menu, cada item vai para o lugar dele no padrão da conta.
  const hidden = placeItem(NEW_USER_NAV, 'contacts', 'hidden');
  expect(placeOf(pinItem(hidden, 'contacts', NEW_USER_NAV), 'contacts')).toBe('juridico');
  expect(placeOf(pinItem(NEW_USER_NAV, 'crm/eventos', NEW_USER_NAV), 'crm/eventos')).toBe('crm');
  expect(placeOf(pinItem(NEW_USER_NAV, 'reports', NEW_USER_NAV), 'reports')).toBe('top');
  expect(placeOf(resolveNav({ top: ['matters'] }, NEW_USER_NAV), 'reports')).toBe('hidden');
});

it('a escolha gravada perde repetidos e desconhecidos, e o item novo entra no lugar dele', () => {
  const nav = resolveNav({
    top: ['matters', 'matters', 'antigo'],
    groups: [{ id: 'financas', name: 'Dinheiro', items: ['charges', 'matters'] }, null],
    hidden: ['calendar'],
  });
  expect(all(nav).sort()).toEqual([...NAV_KEYS].sort());
  expect(nav.top[0]).toBe('matters');
  expect(nav.groups).toHaveLength(1);
  expect(nav.groups[0]).toMatchObject({ name: 'Dinheiro', items: ['charges', 'financial'] });
  // O grupo dele não existe mais: fica solto.
  expect(placeOf(nav, 'reports')).toBe('top');
  expect(placeOf(nav, 'calendar')).toBe('hidden');
});

it('arrastar para baixo põe depois do item; para cima e entre grupos, antes', () => {
  expect(dropItem(DEFAULT_NAV, 'calendar', 'crm').top.slice(0, 3)).toEqual(['inbox', 'crm', 'calendar']);
  expect(dropItem(DEFAULT_NAV, 'crm', 'calendar').top.slice(0, 3)).toEqual(['crm', 'calendar', 'inbox']);
  const nav = dropItem(DEFAULT_NAV, 'matters', 'charges');
  expect(nav.groups[0].items).toEqual(['financial', 'matters', 'charges']);
  expect(nav.top).not.toContain('matters');
});

it('desafixa, fixa de volta no grupo e mantém o item quando o destino não existe', () => {
  const hidden = placeItem(DEFAULT_NAV, 'charges', 'hidden');
  expect(placeOf(hidden, 'charges')).toBe('hidden');
  expect(placeOf(pinItem(hidden, 'charges'), 'charges')).toBe('financas');
  expect(placeOf(pinItem(removeGroup(hidden, 'financas'), 'charges'), 'charges')).toBe('top');
  expect(placeItem(DEFAULT_NAV, 'charges', 'nenhum')).toBe(DEFAULT_NAV);
});

it('o subitem começa só no "Mais" e, fixado, entra logo depois do CRM', () => {
  expect(placeOf(resolveNav({ top: ['matters'] }), 'crm/tarefas')).toBe('hidden');
  const one = pinItem(DEFAULT_NAV, 'crm/tarefas');
  const two = pinItem(one, 'crm/prazos');
  expect(two.top.slice(2, 6)).toEqual(['crm', 'crm/tarefas', 'crm/prazos', 'contacts']);
  expect(resolveNav(two)).toMatchObject({ top: two.top, hidden: two.hidden });
  // Com o CRM fora do menu, o subitem fica solto no topo.
  expect(pinItem(placeItem(DEFAULT_NAV, 'crm', 'hidden'), 'crm/prazos').top.at(-1)).toBe('crm/prazos');
});

it('o vizinho pula o que a pessoa não vê', () => {
  expect(neighbor(DEFAULT_NAV, 'calendar', 1, (key) => key !== 'inbox')).toBe('crm');
  expect(neighbor(DEFAULT_NAV, 'calendar', -1, () => true)).toBeUndefined();
});

it('cria, reordena e desfaz grupos sem perder itens', () => {
  const nav = addGroup(DEFAULT_NAV, 'g1', 'Favoritos', 'matters');
  expect(placeOf(nav, 'matters')).toBe('g1');
  expect(moveGroup(nav, 'g1', 'gestao').groups.map((g) => g.id)).toEqual([
    'financas',
    'juridico',
    'g1',
    'gestao',
  ]);
  const undone = removeGroup(nav, 'g1');
  expect(undone.top.at(-1)).toBe('matters');
  expect(all(undone).sort()).toEqual([...NAV_KEYS].sort());
});
