import { useMemo, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Badge, Banner, Button } from '@orvya/ui';
import { errorMessage } from '@/lib/api';
import { ODS_KEY, useOdsConnection, type OdsModule } from '../odsign/client';
import { odsPath } from '../odsign/paths';
import { mergeByDate, type Dated } from './merge';

export type App = 'orvya' | 'odsign';
export const AppBadge = ({ app }: { app: App }) => (
  <Badge tone={app === 'orvya' ? 'primary' : 'neutral'}>{app === 'orvya' ? 'Orvya' : 'ODSign'}</Badge>
);

/**
 * Se o ODSign entra na página: ligado, com a pessoa dentro e com o módulo dela. `down`: por que não deu para saber, quando a
 * ligação não respondeu.
 */
export function useOdsAvailable(module?: OdsModule) {
  const q = useOdsConnection();
  const on = q.data?.state === 'on';
  const down = q.isError || q.data?.state === 'error' ? (q.data?.message ?? errorMessage(q.error)) : null;
  return { on: on && (!module || q.data!.modules.includes(module)), down, connection: q };
}

/** Diz por que os dados do ODSign faltam numa página dos dois apps, com o caminho para resolver. */
export function OdsMissing({ module }: { module?: OdsModule }) {
  const { on, down, connection } = useOdsAvailable(module);
  if (on || connection.isPending) return null;
  const state = connection.data?.state;
  const text =
    down ??
    (state === 'on'
      ? 'A sua conta do ODSign não tem acesso a esta área.'
      : state === 'sign-in'
        ? 'Entre com a sua conta do ODSign para ver os dados dele aqui.'
        : 'O ODSign ainda não está ligado a este painel.');
  return (
    <div className="mb-4">
      <Banner
        tone={down === null ? 'info' : 'warning'}
        title="Mostrando só o Orvya"
        action={state === 'on' ? undefined : <Link to={odsPath.home()}>Abrir o ODSign</Link>}
      >
        {text}
      </Banner>
    </div>
  );
}

export interface AppPage<T> {
  rows: T[];
  hasMore: boolean;
}
type Load<T> = (page: number, signal: AbortSignal) => Promise<AppPage<T>>;

/** As duas listas numa só, da mais nova para a mais antiga; "Carregar mais" lê a próxima página de cada uma. */
export function useBothApps<T extends Dated>(
  key: readonly unknown[],
  loads: { orvya: Load<T>; odsign: Load<T> },
  enabled: { orvya: boolean; odsign: boolean },
) {
  const options = (app: App) => ({
    queryKey: app === 'orvya' ? ['sa', 'general', ...key] : [...ODS_KEY, 'general', ...key],
    queryFn: ({ pageParam, signal }: { pageParam: number; signal: AbortSignal }) =>
      loads[app](pageParam, signal),
    initialPageParam: 1,
    getNextPageParam: (last: AppPage<T>, _all: AppPage<T>[], page: number) =>
      last.hasMore ? page + 1 : undefined,
    enabled: enabled[app],
  });
  const orvya = useInfiniteQuery(options('orvya'));
  const odsign = useInfiniteQuery(options('odsign'));
  const rows = useMemo(
    () =>
      mergeByDate(
        [orvya, odsign].map((q) => ({
          rows: q.data?.pages.flatMap((p) => p.rows) ?? [],
          hasMore: !!q.hasNextPage,
        })),
      ),
    [orvya, odsign],
  );
  const used = [enabled.orvya && orvya, enabled.odsign && odsign].filter((q) => q !== false);
  return {
    rows,
    loading: used.some((q) => q.isPending),
    /** O app que ainda não respondeu, enquanto o outro já está na tela. */
    waiting: !rows.length
      ? null
      : enabled.orvya && orvya.isPending
        ? 'Orvya'
        : enabled.odsign && odsign.isPending
          ? 'ODSign'
          : null,
    /** Falhou num dos apps: o outro continua na tela. */
    errors: [
      enabled.orvya && orvya.isError && { app: 'Orvya', message: errorMessage(orvya.error) },
      enabled.odsign && odsign.isError && { app: 'ODSign', message: errorMessage(odsign.error) },
    ].filter((e) => !!e),
    hasMore: used.some((q) => q.hasNextPage),
    fetching: used.some((q) => q.isFetchingNextPage),
    more: () => used.forEach((q) => q.hasNextPage && void q.fetchNextPage()),
    refetch: () => used.forEach((q) => void q.refetch()),
  };
}

export function ListTail({
  list,
}: {
  list: {
    waiting: string | null;
    errors: { app: string; message: string }[];
    hasMore: boolean;
    fetching: boolean;
    more: () => void;
    refetch: () => void;
  };
}): ReactNode {
  return (
    <>
      {list.waiting && (
        <p role="status" className="m-0 mt-4 text-center text-sm text-muted-foreground">
          Carregando o {list.waiting}…
        </p>
      )}
      {list.errors.map((e) => (
        <div key={e.app} className="mt-4">
          <Banner
            tone="warning"
            title={`Não foi possível ler o ${e.app}`}
            action={
              <Button size="sm" variant="outline" onClick={list.refetch}>
                Tentar de novo
              </Button>
            }
          >
            {e.message}
          </Banner>
        </div>
      ))}
      {list.hasMore && (
        <div className="mt-4 flex justify-center">
          <Button variant="outline" loading={list.fetching} onClick={list.more}>
            Carregar mais
          </Button>
        </div>
      )}
    </>
  );
}
