import {
  keepPreviousData,
  useInfiniteQuery,
  type InfiniteData,
  type QueryKey,
  type UseInfiniteQueryResult,
  type UseQueryResult,
} from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

/** Página das listas da API. `nextCursor` volta como veio, em `cursor`; `null` é o fim. */
export interface CursorPage<T> {
  items: T[];
  nextCursor: string | null;
  total?: number;
}

export interface CursorList<T, P extends CursorPage<T> = CursorPage<T>> {
  items: T[];
  total: number | undefined;
  /** Primeira página, com os campos extras de cada lista (contagens, permissões). */
  first: P | undefined;
  query: UseInfiniteQueryResult<InfiniteData<P>>;
  /** Pede a próxima página; pode ser chamado à vontade no fim da rolagem. */
  loadMore: () => void;
}

/**
 * Lista que continua ao rolar. O cursor do servidor é uma posição: se um item sai no meio da leitura, os seguintes
 * andam, e um deles pode vir repetido; por isso os itens saem sem repetição.
 */
export function useCursorList<T extends { id: string }, P extends CursorPage<T> = CursorPage<T>>({
  queryKey,
  fetchPage,
  enabled,
  keepPrevious = true,
  refetchInterval,
}: {
  queryKey: QueryKey;
  fetchPage: (cursor: string | undefined, signal: AbortSignal) => Promise<P>;
  enabled?: boolean;
  /** Ao mudar um filtro, mantém a lista anterior na tela até a nova chegar. */
  keepPrevious?: boolean;
  /** De quanto em quanto tempo buscar de novo, conforme o que a primeira página diz. */
  refetchInterval?: (first: P | undefined) => number | false;
}): CursorList<T, P> {
  const query = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam, signal }) => fetchPage(pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: keepPrevious ? keepPreviousData : undefined,
    enabled,
    refetchInterval: ({ state }) => refetchInterval?.(state.data?.pages[0]) ?? false,
  });
  const pages = query.data?.pages;
  const items = useMemo(() => {
    const seen = new Set<string>();
    return (pages ?? []).flatMap((page) =>
      page.items.filter((item) => !seen.has(item.id) && !!seen.add(item.id)),
    );
  }, [pages]);
  const { hasNextPage, isFetching, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = query;
  const canLoadMore = hasNextPage && !isFetchNextPageError;
  // Pedir uma página durante uma atualização a cancelaria, e o cursor antigo pularia os itens que saíram da lista: o
  // pedido espera a atualização terminar.
  const waiting = useRef(false);
  const loadMore = useCallback(() => {
    if (!canLoadMore || isFetchingNextPage) return;
    if (isFetching) waiting.current = true;
    else void fetchNextPage();
  }, [canLoadMore, isFetching, isFetchingNextPage, fetchNextPage]);
  useEffect(() => {
    if (isFetching || !waiting.current) return;
    waiting.current = false;
    if (canLoadMore) void fetchNextPage();
  }, [canLoadMore, isFetching, fetchNextPage]);
  return { items, total: pages?.[0]?.total, first: pages?.[0], query, loadMore };
}

/** Com menos linhas que isto, a tela não enche, e sem rolar ninguém pede a página seguinte. */
const SCREENFUL = 15;
/** Até quantas páginas vêm sozinhas. Depois, a pessoa pesquisa. */
const AUTO_PAGES = 5;

/**
 * Para a lista que deixa itens de fora no aparelho: uma página pode não render linha nenhuma, e as seguintes vêm sozinhas
 * até as linhas encherem a tela. Devolve se ainda está procurando: até lá, não dá para dizer que não há ninguém.
 */
export function useScreenful(
  { query, loadMore }: Pick<CursorList<{ id: string }>, 'query' | 'loadMore'>,
  rows: number,
) {
  const pages = query.data?.pages.length ?? 0;
  const short = !query.isPlaceholderData && rows < SCREENFUL && pages < AUTO_PAGES;
  useEffect(() => {
    if (pages && short) loadMore();
  }, [pages, short, loadMore]);
  const waiting = query.isPending || query.isPlaceholderData;
  return waiting || (short && query.hasNextPage && !query.isFetchNextPageError);
}

/** Puxar para atualizar: gira só enquanto a pessoa pediu, não nas atualizações de fundo. */
export function useRefresh(refresh: () => Promise<unknown>) {
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void refresh().finally(() => setRefreshing(false));
  }, [refresh]);
  return { refreshing, onRefresh };
}

/** Quando a tela volta a aparecer, busca de novo o que tem mais de um minuto. */
export function useRefetchOnFocus({
  dataUpdatedAt,
  refetch,
}: Pick<UseQueryResult, 'dataUpdatedAt' | 'refetch'>) {
  useFocusEffect(
    useCallback(() => {
      if (dataUpdatedAt && Date.now() - dataUpdatedAt > 60_000) void refetch();
    }, [dataUpdatedAt, refetch]),
  );
}
