import { expect, it } from 'vitest';
import type { Summary } from './api';
import { countOf, emptyTitle, filtersOf, readState, titleOf, view, writeState } from './inbox';

const summary = {
  connections: [{ id: 'n1', name: 'Recepção' }],
  lists: [{ id: 't1', name: 'Urgentes', color: 'red' }],
  people: [{ id: 'u1', name: 'Paula', open: 3 }],
  teams: [{ id: 'e1', name: 'Cível', open: 5 }],
  boxes: { ALL: 9, MINE: 2 },
} as unknown as Summary;
const read = (search: string) => readState(new URLSearchParams(search));

it('o endereço guarda só o que não é o padrão', () => {
  const next = writeState(new URLSearchParams('activity=a1'), { box: 'MINE', sort: 'WAITING', table: true });
  expect(next.toString()).toBe('activity=a1&caixa=MINE&ordem=WAITING&visao=tabela');
  expect(writeState(next, { ...view({}), sort: 'RECENT', table: false }).toString()).toBe('activity=a1');
});

it('o endereço antigo das arquivadas abre as fechadas', () => {
  expect(read('caixa=CLOSED')).toMatchObject({ box: 'ALL', status: 'CLOSED' });
  expect(read('caixa=inventada')).toMatchObject({ box: 'ALL', status: 'OPEN' });
});

it('sem situação escolhida, o servidor decide: a pesquisa acha também a adiada', () => {
  expect(filtersOf(read('q=ana')).status).toBeUndefined();
  expect(filtersOf(read('situacao=SNOOZED')).status).toBe('SNOOZED');
});

it('o título, a contagem e o aviso de vazio seguem o que está escolhido', () => {
  expect(titleOf(read('caixa=MINE'), summary)).toBe('Minhas');
  expect(titleOf(read('equipe=e1'), summary)).toBe('Cível');
  expect(titleOf(read('numero=n1'), summary)).toBe('Recepção');
  expect(countOf(read(''), summary)).toBe(9);
  expect(countOf(read('pessoa=u1'), summary)).toBe(3);
  expect(countOf(read('lista=t1'), summary)).toBeUndefined();
  expect(emptyTitle(read('caixa=MINE'))).toBe('Nenhuma conversa com você');
  expect(emptyTitle(read('caixa=MINE&situacao=CLOSED'))).toBe('Nenhuma conversa fechada');
});
