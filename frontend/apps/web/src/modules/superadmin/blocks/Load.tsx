import type { ReactNode } from 'react';
import { Skeleton } from '@orvya/ui';
import { ErrorCard } from '../ui';

/** Carregando, erro ou o conteúdo de uma consulta. */
export function Load<T>({
  query,
  children,
}: {
  query: { data?: T; isError: boolean; error: unknown; refetch: () => void };
  children: (data: T) => ReactNode;
}) {
  if (query.data !== undefined) return <>{children(query.data)}</>;
  if (query.isError) return <ErrorCard error={query.error} onRetry={query.refetch} />;
  return <Skeleton height={72} count={5} />;
}
