import type { Activity } from '@/features/atividades/types';
import { append, canMoveTo, moveCard, type Board, type Stage } from './stages';

const stage = (id: string, status: Stage['status']): Stage => ({
  id,
  name: id,
  color: 'blue',
  status,
  isDefault: true,
});
const card = (id: string) => ({ id, status: 'OPEN', overdue: true }) as Activity;
const open = stage('fazer', 'OPEN');
const doing = stage('andamento', 'OPEN');
const done = stage('feito', 'DONE');
const board: Board = {
  columns: [
    { stage: open, items: [card('a'), card('b')], nextCursor: null, total: 2 },
    { stage: doing, items: [], nextCursor: null, total: 0 },
    { stage: done, items: [], nextCursor: null, total: 0 },
  ],
  total: 2,
  canManage: false,
};

it('leva o cartão para o topo da outra coluna e acerta os totais', () => {
  const moved = moveCard(board, 'a', done);
  expect(moved.columns.map(({ total }) => total)).toEqual([1, 0, 1]);
  expect(moved.columns[2].items[0]).toMatchObject({ id: 'a', status: 'DONE', overdue: false });
});

it('não muda nada na mesma coluna nem com uma atividade que não está à vista', () => {
  expect(moveCard(board, 'a', open)).toBe(board);
  expect(moveCard(board, 'x', done)).toBe(board);
});

it('mudar de situação pede a permissão de concluir', () => {
  const editor = { canEdit: true, canDelete: false, canComplete: false };
  expect(canMoveTo(card('a'), editor, doing)).toBe(true);
  expect(canMoveTo(card('a'), editor, done)).toBe(false);
  expect(canMoveTo(card('a'), { ...editor, canComplete: true }, done)).toBe(true);
});

it('a página seguinte não repete quem já está na coluna', () => {
  const column = append(board.columns[0], { items: [card('b'), card('c')], nextCursor: 'n' });
  expect(column.items.map(({ id }) => id)).toEqual(['a', 'b', 'c']);
  expect(column).toMatchObject({ nextCursor: 'n', total: 2 });
});
