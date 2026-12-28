import type { TagRef } from '@/features/etiquetas/api';
import type { Activity, ActivityPermissions, ActivityStatus } from '@/features/atividades/types';

/** Status criado pelo escritório: uma coluna do quadro. `status` é a situação a que ele pertence. */
export interface Stage extends TagRef {
  status: ActivityStatus;
  /** Recebe as atividades da situação que não têm status próprio; não pode ser excluído. */
  isDefault: boolean;
}
export interface BoardColumn {
  stage: Stage;
  items: Activity[];
  nextCursor: string | null;
  total: number;
}
export interface Board {
  columns: BoardColumn[];
  total: number;
  /** A pessoa cria, edita, ordena e exclui status. */
  canManage: boolean;
}

/** Entre status da mesma situação basta poder editar; concluir, cancelar e reabrir pedem a permissão própria. */
export const canMoveTo = (
  activity: Pick<Activity, 'status'>,
  { canEdit, canComplete }: ActivityPermissions,
  to: Stage,
) => canComplete || (canEdit && to.status === activity.status);

/** Quadro com a atividade no topo da nova coluna; a posição certa vem do servidor logo em seguida. */
export function moveCard(board: Board, id: string, to: Stage): Board {
  const from = board.columns.find(({ items }) => items.some((item) => item.id === id));
  const card = from?.items.find((item) => item.id === id);
  if (!from || !card || from.stage.id === to.id) return board;
  return {
    ...board,
    columns: board.columns.map((column) => {
      if (column === from)
        return { ...column, items: column.items.filter((item) => item.id !== id), total: column.total - 1 };
      if (column.stage.id === to.id)
        return {
          ...column,
          items: [
            { ...card, status: to.status, overdue: card.overdue && to.status === 'OPEN' },
            ...column.items,
          ],
          total: column.total + 1,
        };
      return column;
    }),
  };
}

/** Acrescenta uma página à coluna; quem mudou de lugar entre uma página e outra não se repete. */
export function append(
  column: BoardColumn,
  page: { items: Activity[]; nextCursor: string | null; total?: number },
): BoardColumn {
  const seen = new Set(column.items.map((item) => item.id));
  return {
    ...column,
    items: [...column.items, ...page.items.filter((item) => !seen.has(item.id))],
    nextCursor: page.nextCursor,
    total: page.total ?? column.total,
  };
}
