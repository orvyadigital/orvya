import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useInfiniteQuery } from '@tanstack/react-query';
import { EmptyState, FormSection, Skeleton } from '@orvya/ui';
import type { ActivityStatus } from '@orvya/shared';
import { ErrorCard } from '@/components/ErrorCard';
import { ActivityList } from '@/modules/activities/ActivityList';
import type { Activity } from '@/modules/activities/api';
import { api } from '@/lib/api';

interface Page {
  items: Activity[];
  total: number;
  nextCursor: string | null;
}

const PAGE_SIZE = 100;
const GROUPS: { status: ActivityStatus; title: string }[] = [
  { status: 'OPEN', title: 'Em aberto' },
  { status: 'DONE', title: 'Concluídas' },
  { status: 'CANCELED', title: 'Canceladas' },
];

/**
 * Atividades do processo em grupos, como na Área de trabalho: sem busca, sem filtros e sem paginação. Atividade
 * por processo é pouca, então a fileira de filtros da lista grande não ajudava a achar nada, só ocupava o topo da
 * aba; quem procura atividade entre processos usa a Agenda ou a Área de trabalho. Os grupos são "Em aberto"
 * (vencidas, de hoje e futuras juntas, pela data de vencimento, as vencidas primeiro), "Concluídas" e
 * "Canceladas", em accordions no `FormSection`: o de abertas começa aberto, os outros fechados, e grupo vazio não
 * aparece. Dentro de cada accordion a lista vai embutida, só com divisórias, porque o cabeçalho da seção já
 * delimita o grupo. O atalho de vencidas do resumo do processo cai aqui com as abertas expandidas e as vencidas
 * no topo, que é o que ele queria mostrar. Sem botão de adicionar na aba: o "+" duplicava o "Adicionar" do
 * cabeçalho, que é por onde se cria atividade (decisão de 08/12/2026).
 */
export function MatterActivitiesTab({ matterId }: { matterId: string }) {
  const [, setParams] = useSearchParams();
  const [expanded, setExpanded] = useState({ OPEN: true, DONE: false, CANCELED: false });

  // Todas as atividades do processo, página a página até acabar: são poucas, os grupos precisam de todas.
  const list = useInfiniteQuery({
    queryKey: ['activities', 'matter', matterId, 'grouped'],
    queryFn: ({ pageParam, signal }) =>
      api.get<Page>(
        '/activities',
        {
          matterId,
          status: 'ALL',
          sort: 'dueDate:asc',
          limit: PAGE_SIZE,
          ...(pageParam ? { cursor: pageParam } : {}),
        },
        { signal },
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
  const { hasNextPage, isFetching, isError, fetchNextPage } = list;
  useEffect(() => {
    // Depois de uma falha, quem pede de novo é a pessoa, pelo aviso abaixo dos grupos.
    if (hasNextPage && !isFetching && !isError) void fetchNextPage();
  }, [hasNextPage, isFetching, isError, fetchNextPage]);

  const items = list.data?.pages.flatMap((page) => page.items) ?? [];

  const openActivity = (id: string) =>
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      next.set('activity', id);
      return next;
    });

  return (
    <div className="min-w-0">
      {list.isLoading ? (
        <Skeleton count={4} height={30} />
      ) : list.isError && !list.data ? (
        <ErrorCard error={list.error} onRetry={() => list.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState compact illustration="tasks" title="Nenhuma atividade neste processo" />
      ) : (
        <>
          {GROUPS.map(({ status, title }) => {
            const group = items.filter((i) => i.status === status);
            return (
              group.length > 0 && (
                <FormSection
                  key={status}
                  collapsible
                  className={status === 'OPEN' ? undefined : 'mt-6'}
                  title={`${title} (${group.length})`}
                  open={expanded[status]}
                  onOpenChange={(open) => setExpanded((current) => ({ ...current, [status]: open }))}
                >
                  <ActivityList plain embedded items={group} onOpen={openActivity} />
                </FormSection>
              )
            );
          })}
          {isError && hasNextPage && !isFetching && (
            <div className="mt-6">
              <ErrorCard
                title="Não foi possível carregar todas as atividades."
                error={list.error}
                onRetry={() => fetchNextPage()}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}
