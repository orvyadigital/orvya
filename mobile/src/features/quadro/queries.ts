import { keepPreviousData, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import type { Activity } from '@/features/atividades/types';
import { api } from '@/lib/api';
import type { CursorPage } from '@/lib/lists';
import { append, moveCard, type Board, type BoardColumn, type Stage } from './stages';

export type BoardQuery = Record<string, string | undefined>;
const BOARDS = ['crm', 'board'] as const;

const nextPage = (column: BoardColumn, filters: BoardQuery, signal?: AbortSignal) =>
  api.get<CursorPage<Activity>>(
    `/crm/stages/${column.stage.id}/activities`,
    { ...filters, cursor: column.nextCursor ?? undefined },
    { signal },
  );

export function useBoard(filters: BoardQuery) {
  const client = useQueryClient();
  const key = [...BOARDS, filters];
  const loading = useRef(new Set<string>());
  const query = useQuery<Board>({
    queryKey: key,
    // Ao trocar o filtro, o quadro anterior fica na tela até o novo chegar.
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }) => {
      const shown = client.getQueryData<Board>(key);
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
  /** Pode ser chamado à vontade no fim da rolagem: cada página é pedida uma vez. */
  const loadMore = async (column: BoardColumn) => {
    const { stage, nextCursor } = column;
    if (!nextCursor || query.isPlaceholderData || loading.current.has(stage.id)) return;
    loading.current.add(stage.id);
    try {
      const page = await nextPage(column, filters);
      client.setQueryData<Board>(
        key,
        (board) =>
          board && {
            ...board,
            columns: board.columns.map((item) =>
              // O quadro atualizado no meio do caminho já tem outra página: a que chegou não serve mais.
              item.stage.id === stage.id && item.nextCursor === nextCursor ? append(item, page) : item,
            ),
          },
      );
    } catch {
      // Chegar ao fim da coluna de novo repete o pedido.
    } finally {
      loading.current.delete(stage.id);
    }
  };
  return { query, loadMore };
}

export const useStages = (enabled = true) =>
  useQuery({
    queryKey: ['crm', 'stages'],
    queryFn: ({ signal }) => api.get<Stage[]>('/crm/stages', undefined, { signal }),
    staleTime: 60_000,
    enabled,
  });

/** Move o cartão em todos os quadros já abertos, antes de o servidor responder. */
export async function moveInBoards(client: QueryClient, id: string, to: Stage) {
  await client.cancelQueries({ queryKey: BOARDS });
  client.setQueriesData<Board>({ queryKey: BOARDS }, (board) => board && moveCard(board, id, to));
}
