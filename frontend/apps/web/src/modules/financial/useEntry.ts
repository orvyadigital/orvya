import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { Entry } from './api';

export const entryKey = (id?: string) => ['financial', 'entry', id];

/** Um lançamento com os anexos: o formulário, a visualização, a baixa e os anexos dividem a mesma consulta. */
export const useEntry = (id: string | undefined, options?: { retry: boolean }) =>
  useQuery({
    queryKey: entryKey(id),
    queryFn: ({ signal }) => api.get<Entry>(`/financial/entries/${id}`, undefined, { signal }),
    enabled: !!id,
    ...options,
  });
