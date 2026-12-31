import { keepPreviousData, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { ActivityStatus } from '@orvya/shared';
import { api } from '@/lib/api';
import type { Activity, Page, Perms } from '@/modules/activities/api';
import type { TagColor } from '@/modules/tags/api';

/** Fase do quadro: o status das atividades visto pelo escritório. `status` é a situação a que ela pertence. */
export interface Stage {
  id: string;
  name: string;
  /** A mesma paleta das etiquetas. */
  color: TagColor;
  status: ActivityStatus;
  /** Recebe as atividades da situação que não têm fase própria; não pode ser excluída. */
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
  /** Quem entrou cria, edita, ordena e exclui status. */
  canManage: boolean;
}
export type BoardFilters = Record<string, string | undefined>;

export const stagesKey = ['crm', 'stages'] as const;
const boardsKey = ['crm', 'board'] as const;
export const boardKey = (filters: BoardFilters) => [...boardsKey, filters] as const;

/** Acrescenta uma página à coluna; quem mudou de lugar entre uma página e outra não se repete. */
function append(column: BoardColumn, page: Page<Activity>): BoardColumn {
  const seen = new Set(column.items.map((item) => item.id));
  return {
    ...column,
    items: [...column.items, ...page.items.filter((item) => !seen.has(item.id))],
    nextCursor: page.nextCursor,
    total: page.total ?? column.total,
  };
}

const nextPage = (column: BoardColumn, filters: BoardFilters, signal?: AbortSignal) =>
  api.get<Page<Activity>>(
    `/crm/stages/${column.stage.id}/activities`,
    { ...filters, cursor: column.nextCursor ?? undefined },
    { signal },
  );

export function useBoard(filters: BoardFilters) {
  const qc = useQueryClient();
  const key = boardKey(filters);
  const query = useQuery<Board>({
    queryKey: key,
    // Ao trocar o filtro, o quadro anterior fica na tela até o novo chegar.
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }) => {
      const shown = qc.getQueryData<Board>(key);
      const board = await api.get<Board>('/crm/board', filters, { signal });
      // Ao atualizar, cada coluna volta com ao menos o que já estava aberto nela.
      const columns = await Promise.all(
        board.columns.map(async (first) => {
          const wanted = shown?.columns.find(({ stage }) => stage.id === first.stage.id)?.items.length ?? 0;
          let column = first;
          while (column.nextCursor && column.items.length < wanted)
            column = append(column, await nextPage(column, filters, signal));
          return column;
        }),
      );
      return { ...board, columns };
    },
  });
  const loadMore = async (column: BoardColumn) => {
    const page = await nextPage(column, filters);
    qc.setQueryData<Board>(
      key,
      (board) =>
        board && {
          ...board,
          columns: board.columns.map((item) =>
            // O quadro atualizado no meio do caminho já tem outra página: a que chegou não serve mais.
            item.stage.id === column.stage.id && item.nextCursor === column.nextCursor
              ? append(item, page)
              : item,
          ),
        },
    );
  };
  return { ...query, loadMore };
}

export const useStages = () =>
  useQuery({
    queryKey: stagesKey,
    staleTime: 60_000,
    queryFn: ({ signal }) => api.get<Stage[]>('/crm/stages', undefined, { signal }),
  });

export function invalidateStages(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: ['crm'] });
  // O painel da atividade mostra o nome e a cor do status.
  void qc.invalidateQueries({ queryKey: ['activity'] });
}

/** Quadro com a atividade no topo da nova coluna; a posição certa vem do servidor logo em seguida. */
export function moveCard(board: Board, id: string, to: Stage): Board {
  const from = board.columns.find(({ items }) => items.some((item) => item.id === id));
  const card = from?.items.find((item) => item.id === id);
  if (!from || !card || from.stage.id === to.id) return board;
  return {
    ...board,
    columns: board.columns.map((column) => {
      if (column === from)
        return {
          ...column,
          items: column.items.filter((item) => item.id !== id),
          total: column.total - 1,
        };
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

/** Move o cartão em todos os quadros já abertos, antes de o servidor responder. */
export async function moveInBoards(qc: QueryClient, id: string, to: Stage) {
  await qc.cancelQueries({ queryKey: boardsKey });
  qc.setQueriesData<Board>({ queryKey: boardsKey }, (board) => board && moveCard(board, id, to));
}

/** Entre status da mesma situação basta poder editar; concluir, cancelar e reabrir pedem a permissão própria. */
export const canMoveTo = (
  activity: Pick<Activity, 'status'>,
  permissions: Pick<Perms, 'canEdit' | 'canComplete'>,
  to: Stage,
) => permissions.canComplete || (permissions.canEdit && to.status === activity.status);

/** Status e "Atrasada" no painel da atividade: cápsula do tamanho das demais (a da prioridade), sem caixa alta. */
export const stagePillClass =
  'min-h-6 rounded-full px-2 text-sm font-normal normal-case! [&>:is(svg,[data-symbol])]:size-3!';
