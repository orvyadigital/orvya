import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useToast } from '@orvya/ui';
import { api, ApiError, errorMessage } from '@/lib/api';
import type { AttentionItem } from '../../blocks/Attention';
import type { FailedJob } from '../../blocks/FailedJobs';
import type { Release as BlockRelease, ReleaseState } from '../../blocks/Releases';
import type { Service, ServiceKey } from '../../blocks/services';
import type {
  Dashboard,
  PendingItem,
  Release,
  ReleaseStatus,
  ReleaseStatusResponse,
  Resources,
  ServerData,
  ServiceStatus,
  SystemData,
} from './types';

// Os dados do Orvya e do servidor, com a mesma consulta no Painel geral, no do Orvya e no Sistema.

const get =
  <T>(path: string) =>
  ({ signal }: { signal: AbortSignal }) =>
    api.get<T>(path, undefined, { signal });
const MINUTE = 60_000;

export const useDashboard = () =>
  useQuery({
    queryKey: ['sa', 'dashboard'],
    queryFn: get<Dashboard>('/superadmin/dashboard'),
    refetchInterval: MINUTE,
  });
export const useSystem = () =>
  useQuery({
    queryKey: ['sa', 'system'],
    queryFn: get<SystemData>('/superadmin/system'),
    refetchInterval: MINUTE,
  });
export const useFailedJobs = () =>
  useQuery({
    queryKey: ['sa', 'system', 'failed-jobs'],
    queryFn: get<{
      total: number;
      items: { id: string; name: string; error: string | null; createdAt: string | null }[];
    }>('/superadmin/system/failed-jobs'),
    refetchInterval: MINUTE,
  });
/** Uso da máquina ao vivo, a cada 5 s com a aba à vista. */
export const useResources = () =>
  useQuery({
    queryKey: ['sa', 'system', 'resources'],
    queryFn: get<Resources>('/superadmin/system/resources'),
    refetchInterval: 5000,
    refetchIntervalInBackground: false,
  });
/** Dados e pedidos da VPS; com um pedido em andamento, acompanha até terminar. */
export const useServer = () =>
  useQuery({
    queryKey: ['sa', 'system', 'vps'],
    queryFn: get<ServerData>('/superadmin/system/vps'),
    refetchInterval: (q) =>
      q.state.data?.requests.some((r) => r.status === 'pending' || r.status === 'running') ? 3000 : false,
  });

/** Uma ação do sistema: avisa o andamento, mostra a resposta, guarda os erros por campo e relê o que ela muda. */
export function useSystemAction() {
  const toast = useToast();
  const client = useQueryClient();
  const [pending, setPending] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const refresh = useCallback(() => {
    for (const key of ['system', 'dashboard']) void client.invalidateQueries({ queryKey: ['sa', key] });
  }, [client]);
  const run = useCallback(
    async (
      method: 'POST' | 'DELETE',
      path: string,
      { success = 'Feito.', body }: { success?: string; body?: object } = {},
    ) => {
      setPending(true);
      setErrors({});
      const id = toast.loading('Executando…');
      try {
        const url = `/superadmin/system/${path}`;
        const result = await (method === 'POST'
          ? api.post<{ message?: string } | undefined>(url, body)
          : api.del<{ message?: string } | undefined>(url));
        toast.success(result?.message ?? success, { id });
        refresh();
        return true;
      } catch (e) {
        if (e instanceof ApiError) setErrors(e.fieldErrors);
        toast.error(errorMessage(e), { id });
        return false;
      } finally {
        setPending(false);
      }
    },
    [toast, refresh],
  );
  return { run, pending, errors, refresh };
}

/**
 * A troca de versão em andamento, com o registro ao vivo. O app reinicia no meio e fica instantes sem responder: a consulta
 * segue tentando, e `offline` diz isso à tela. `onFinished` recebe a versão que ficou no ar.
 */
export function useActiveRelease(release: Release, onFinished: (version: string) => void) {
  const q = useQuery({
    queryKey: ['sa', 'system', 'release-status'],
    queryFn: get<ReleaseStatusResponse>('/superadmin/system/releases/status'),
    refetchInterval: 3000,
    retry: false,
  });
  const finished = useRef(onFinished);
  finished.current = onFinished;
  // Só o que chegou depois de abrir: o fim da troca anterior pode ainda estar guardado.
  const [since] = useState(() => Date.now());
  const done = q.data && !q.data.active && q.dataUpdatedAt >= since ? q.data.version : null;
  useEffect(() => {
    if (done) finished.current(done);
  }, [done]);
  return { release: q.data?.active ?? release, offline: q.isError };
}

const KEYS: Record<string, ServiceKey> = {
  api: 'api',
  database: 'database',
  redis: 'cache',
  worker: 'queue',
  scheduler: 'scheduler',
  storage: 'storage',
  mail: 'mail',
  engine: 'documents',
};
export const TONE: Record<ServiceStatus['status'], Service['tone']> = {
  ok: 'success',
  warning: 'warning',
  error: 'danger',
  off: 'off',
};
export const toServices = (services: ServiceStatus[] = []): Service[] =>
  services
    .filter((s) => KEYS[s.key])
    .map((s) => ({ key: KEYS[s.key], tone: TONE[s.status], detail: s.detail, to: s.link }));

/** Só o que a lista mostra: um campo a mais da API não chega à tela. */
export const toAttention = (pending: PendingItem[]): AttentionItem[] =>
  pending.map(({ kind, label, count, detail, tone, link }) => ({
    key: kind,
    label,
    count,
    detail,
    tone,
    to: link,
  }));

const STATE: Record<ReleaseStatus, ReleaseState> = {
  PENDING: 'pending',
  RUNNING: 'running',
  SUCCESS: 'success',
  FAILED: 'failed',
  CANCELED: 'canceled',
};
export const toRelease = (r: Release): BlockRelease => ({
  id: r.id,
  version: r.version,
  previous: r.previousVersion,
  notes: r.notes,
  state: STATE[r.status],
  stateLabel: r.statusLabel,
  log: r.log,
  requestedBy: r.requestedBy,
  at: r.finishedAt ?? r.createdAt,
});
export const toJob = (j: {
  id: string;
  name: string;
  error: string | null;
  createdAt: string | null;
}): FailedJob => ({ id: j.id, name: j.name, error: j.error, at: j.createdAt });
