import { ErrorCard } from '@/components/ErrorCard';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import {
  ByResponsibleCard,
  DashboardFilters,
  DashboardToolbar,
  type ByResp,
  type DashboardFilterValue,
  type Totals,
} from './charts';
import { PERIOD_OPTIONS } from './DashboardsPage';

interface Analysis {
  updatedAt: string;
  period: { label: string };
  toDo: { totals: Totals; byResponsible: ByResp[] };
  done: { totals: Totals; byResponsible: ByResp[] };
}

/** Análise de atividades (dashboard/activities): a concluir no período e concluídas nos últimos 3 meses. */
export function ActivitiesAnalysisPanel() {
  const [filters, setFilters] = useState<DashboardFilterValue>({ period: 'week', people: [], client: null });
  const { period } = filters;
  const ids = filters.people.map((r) => r.id);
  const q = useQuery({
    queryKey: ['dashboards', 'activities', period, ids],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      api.get<Analysis>('/dashboards/activities', { period, responsibleIds: ids.join(',') }, { signal }),
  });
  const d = q.data;
  if (q.isError) return <ErrorCard error={q.error} onRetry={() => q.refetch()} />;
  return (
    <>
      <DashboardToolbar>
        <DashboardFilters
          title="Filtros da análise de atividades"
          periods={PERIOD_OPTIONS}
          defaultPeriod="week"
          people
          value={filters}
          onChange={setFilters}
        />
      </DashboardToolbar>
      <div className="stack-sm">
        <ByResponsibleCard
          title="Atividades a concluir"
          description={d && `${d.period.label}.`}
          loading={q.isLoading}
          emptyText="Nenhuma atividade a concluir no período"
          totals={d?.toDo.totals}
          rows={d?.toDo.byResponsible}
        />
        <ByResponsibleCard
          title="Atividades concluídas"
          description="Últimos 3 meses."
          loading={q.isLoading}
          emptyText="Nenhuma atividade concluída nos últimos 3 meses"
          totals={d?.done.totals}
          rows={d?.done.byResponsible}
        />
      </div>
    </>
  );
}
