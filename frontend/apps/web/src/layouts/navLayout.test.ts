import { expect, it } from 'vitest';
import {
  addGroup,
  DEFAULT_NAV,
  dropItem,
  moveGroup,
  NAV_CATALOG,
  NAV_KEYS,
  neighbor,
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

it('no padrão, tudo fica no grupo da função dele, com os menos usados só no "Mais"', () => {
  expect(NAV_CATALOG.flatMap(({ items }) => items).sort()).toEqual([...NAV_KEYS].sort());
  expect(DEFAULT_NAV.top).toEqual([]);
  expect(Object.fromEntries(DEFAULT_NAV.groups.map(({ name, items }) => [name, items]))).toEqual({
    Atividades: ['calendar', 'crm/audiencias', 'crm/prazos', 'crm/tarefas'],
    Clientes: ['inbox', 'contacts', 'consultations'],
    Jurídico: ['matters', 'publications', 'signatures'],
    Finanças: ['financial', 'charges'],
    Gestão: [],
  });
  // Fixado, cada um entra no grupo da função dele.
  expect(placeOf(pinItem(DEFAULT_NAV, 'documents'), 'documents')).toBe('juridico');
  expect(placeOf(pinItem(DEFAULT_NAV, 'reports'), 'reports')).toBe('gestao');
  expect(placeOf(pinItem(DEFAULT_NAV, 'crm/eventos'), 'crm/eventos')).toBe('atividades');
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
  expect(placeOf(nav, 'contacts')).toBe('top');
  expect(placeOf(nav, 'reports')).toBe('hidden');
  expect(placeOf(nav, 'calendar')).toBe('hidden');
});

it('arrastar para baixo põe depois do item; para cima e entre grupos, antes', () => {
  const clients = (nav: typeof DEFAULT_NAV) => nav.groups[1].items;
  expect(clients(dropItem(DEFAULT_NAV, 'inbox', 'consultations'))).toEqual([
    'contacts',
    'consultations',
    'inbox',
  ]);
  expect(clients(dropItem(DEFAULT_NAV, 'consultations', 'inbox'))).toEqual([
    'consultations',
    'inbox',
    'contacts',
  ]);
  const nav = dropItem(DEFAULT_NAV, 'matters', 'charges');
  expect(nav.groups[3].items).toEqual(['financial', 'matters', 'charges']);
  expect(nav.groups[2].items).not.toContain('matters');
});

it('desafixa, fixa de volta no grupo e mantém o item quando o destino não existe', () => {
  const hidden = placeItem(DEFAULT_NAV, 'charges', 'hidden');
  expect(placeOf(hidden, 'charges')).toBe('hidden');
  expect(placeOf(pinItem(hidden, 'charges'), 'charges')).toBe('financas');
  expect(placeOf(pinItem(removeGroup(hidden, 'financas'), 'charges'), 'charges')).toBe('top');
  expect(placeItem(DEFAULT_NAV, 'charges', 'nenhum')).toBe(DEFAULT_NAV);
});

it('com o CRM fixado, o subitem entra logo depois dele', () => {
  const crm = placeItem(DEFAULT_NAV, 'crm', 'top');
  const one = pinItem(placeItem(crm, 'crm/tarefas', 'hidden'), 'crm/tarefas');
  const two = pinItem(one, 'crm/eventos');
  expect(two.top).toEqual(['crm', 'crm/tarefas', 'crm/eventos']);
  expect(resolveNav(two)).toMatchObject({ top: two.top, hidden: two.hidden });
});

it('o vizinho pula o que a pessoa não vê', () => {
  expect(neighbor(DEFAULT_NAV, 'inbox', 1, (key) => key !== 'contacts')).toBe('consultations');
  expect(neighbor(DEFAULT_NAV, 'inbox', -1, () => true)).toBeUndefined();
});

it('cria, reordena e desfaz grupos sem perder itens', () => {
  const nav = addGroup(DEFAULT_NAV, 'g1', 'Favoritos', 'matters');
  expect(placeOf(nav, 'matters')).toBe('g1');
  expect(moveGroup(nav, 'g1', 'gestao').groups.map((g) => g.id)).toEqual([
    'atividades',
    'clientes',
    'juridico',
    'financas',
    'g1',
    'gestao',
  ]);
  const undone = removeGroup(nav, 'g1');
  expect(undone.top).toEqual(['matters']);
  expect(all(undone).sort()).toEqual([...NAV_KEYS].sort());
});
