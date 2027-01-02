import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Badge, Button, Pagination, type AcOption, type BadgeTone } from '@orvya/ui';
import { api } from '@/lib/api';
import { useSaPerms } from '../ui';
import { fromOdsign } from './paths';
import { odsData, type OdsPage, type OdsQuery } from './client';

// Peças comuns das páginas do ODSign no console.

export type OdsTone = 'success' | 'danger' | 'warning' | 'info' | 'neutral' | 'accent';
export const odsTone = (tone: string): BadgeTone =>
  tone === 'accent' ? 'primary' : ((tone as BadgeTone) ?? 'neutral');

export const OdsBadge = ({ tone, children }: { tone: string; children: ReactNode }) => (
  <Badge status tone={odsTone(tone)}>
    {children}
  </Badge>
);

export { Load as OdsLoad } from '../blocks/Load';
export { Kpis as OdsKpis, type KpiItem as OdsKpiItem } from '../blocks/AppHome';
export { useConfirmDetails as useOdsConfirm, type ConfirmDetails as OdsConfirm } from '../blocks/confirm';

/** Link que veio do ODSign, na página correspondente do console; sem página aqui, ou sem a área dela, só o texto. */
export function OdsLink({ href, children }: { href: string | null | undefined; children: ReactNode }) {
  const { canOpen } = useSaPerms();
  const to = fromOdsign(href);
  return to && canOpen(to) ? <Link to={to}>{children}</Link> : <>{children}</>;
}

/**
 * Filtros de uma lista do ODSign refletidos na URL, com os nomes de lá: a consulta vai como está. Trocar um filtro volta à
 * primeira página.
 */
export function useOdsFilters<K extends string>(keys: readonly K[], keep: readonly K[] = []) {
  const [params, setParams] = useSearchParams();
  const keyList = keys.join();
  const keepList = keep.join();
  const values = useMemo(
    () =>
      Object.fromEntries((keyList.split(',') as K[]).map((k) => [k, params.get(k) ?? ''])) as Record<
        K,
        string
      >,
    [params, keyList],
  );
  const page = Math.max(1, Number(params.get('page')) || 1);
  const set = useCallback(
    (patch: Partial<Record<K | 'page', string | number | null>>) =>
      setParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          if (!('page' in patch)) next.delete('page');
          for (const [k, v] of Object.entries(patch) as [string, string | number | null | undefined][])
            if (v === null || v === undefined || v === '') next.delete(k);
            else next.set(k, String(v));
          return next;
        },
        { replace: true },
      ),
    [setParams],
  );
  const clearable = useMemo(() => {
    const kept = keepList.split(',');
    return (keyList.split(',') as K[]).filter((k) => !kept.includes(k));
  }, [keyList, keepList]);
  const clear = useCallback(
    () => set(Object.fromEntries(clearable.map((k) => [k, null])) as Parameters<typeof set>[0]),
    [set, clearable],
  );
  const query = useMemo<OdsQuery>(() => ({ ...values, ...(page > 1 ? { page } : {}) }), [values, page]);
  return { values, page, query, set, clear, active: clearable.some((k) => values[k]) };
}

/** As linhas marcadas de uma lista. A que sai dela, excluída ou fora do filtro depois de uma mudança, deixa de contar. */
export function useOdsSelection(rows: readonly { id: number }[] | undefined) {
  const [marked, setSelected] = useState<string[]>([]);
  const selected = useMemo(
    () => marked.filter((id) => rows?.some((row) => String(row.id) === id)),
    [marked, rows],
  );
  return [selected, setSelected] as const;
}

/** Paginação de uma lista do ODSign (o tamanho da página é o de lá). */
export function OdsPagination({
  meta,
  onPage,
}: {
  meta: OdsPage<unknown>['meta'] | null | undefined;
  onPage: (page: number) => void;
}) {
  if (!meta || meta.last_page <= 1) return null;
  // `hasMore` em vez de `total`: o ODSign usa páginas menores que o padrão daqui, e o total esconderia os botões.
  return (
    <Pagination
      page={meta.current_page}
      pageSize={meta.per_page}
      hasMore={meta.current_page < meta.last_page}
      onPage={onPage}
    />
  );
}

/** Contas e pessoas do ODSign para o `Autocomplete`. */
interface PickItem {
  id: number;
  name: string;
  detail?: string | null;
  email?: string | null;
}
const picker =
  (path: string) =>
  async (q: string): Promise<AcOption[]> =>
    (await api.get<PickItem[]>(odsData(path), { q })).map((i) => ({
      id: String(i.id),
      label: i.name,
      sublabel: i.detail ?? i.email ?? null,
    }));
export const loadOdsAccounts = picker('/buscar/contas');
export const loadOdsPeople = picker('/buscar/pessoas');

/** Rodapé "Cancelar" e "Salvar" de um cartão, como nas configurações do Orvya; ativos só com alteração. */
export const SaveBar = ({
  dirty,
  loading,
  label = 'Salvar',
  onSave,
  onReset,
}: {
  dirty: boolean;
  loading?: boolean;
  label?: string;
  onSave: () => void;
  onReset?: () => void;
}) => (
  <div className="flex flex-wrap justify-end gap-2">
    {onReset && (
      <Button variant="cancel" disabled={!dirty || loading} onClick={onReset}>
        Cancelar
      </Button>
    )}
    <Button disabled={!dirty} loading={loading} onClick={onSave}>
      {label}
    </Button>
  </div>
);
