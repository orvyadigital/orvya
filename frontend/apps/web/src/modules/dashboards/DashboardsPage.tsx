import { plural } from '@/lib/format';
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  ChartLegend,
  ChartLegendContent,
} from '@orvya/ui/shadcn/chart';
import { ErrorCard } from '@/components/ErrorCard';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, Navigate, useParams } from 'react-router-dom';
import { Bar, Cell, Pie, PieChart } from 'recharts';
import { ACTIVITY_TYPE_LABEL } from '@orvya/shared';
import { Icon, Segmented, Select, Tabs } from '@orvya/ui';
import { TYPE_COLOR } from '@/lib/activityAppearance';
import { api } from '@/lib/api';
import { CompareTab, variationText } from './CompareTab';
import {
  ByResponsibleCard,
  ChartCard,
  ChartData,
  dash,
  DashboardFilters,
  DashboardToolbar,
  PeriodChart,
  type DashboardFilterValue,
  RankingChart,
  SERIES,
  ShareList,
  TYPE_ORDER,
  TypeKpis,
  type ByResp,
  type Totals,
} from './charts';

export type Tab = 'overview' | 'strategic' | 'personal' | 'compare';
export const PERIOD_OPTIONS = [
  { value: 'week', label: 'Esta semana' },
  { value: 'month', label: 'Este mês' },
  { value: 'next30', label: 'Próximos 30 dias' },
  { value: 'last30', label: 'Últimos 30 dias' },
  { value: 'last90', label: 'Últimos 90 dias' },
  { value: 'year', label: 'Este ano' },
];

interface Overview {
  updatedAt: string;
  overdue: { totals: Totals; byResponsible: ByResp[] };
  movement: {
    periodDays: number;
    active: number;
    withMovement: number;
    withoutMovement: number;
    weekly: { key: string; label: string; count: number }[];
    monthly: { key: string; label: string; count: number }[];
  };
  matters: {
    months: { key: string; label: string; count: number; variation: number }[];
    current: number;
    variation: number;
    lawsuits: number;
    cases: number;
  };
}
interface Strategic {
  updatedAt: string;
  period: { label: string };
  movementByResponsible: {
    insufficient: boolean;
    minimum: number;
    items: { userId: string; name: string; count: number }[];
  };
  toDoByResponsible: { totals: Totals; items: ByResp[] };
  activeMattersByResponsible: {
    total: number;
    items: { userId: string; name: string; count: number; pct: number }[];
  };
  doneByResponsible: { totals: Totals; items: ByResp[] };
  mattersCreatedClosed: { key: string; label: string; created: number; closed: number }[];
}
interface Personal {
  updatedAt: string;
  months: ({ key: string; label: string; total: number } & Totals)[];
  totals: Totals;
}

export const BI_TABS = ['overview', 'strategic', 'personal', 'compare'] as const;

/** Endereço do Business Intelligence: um item do menu secundário de Relatórios (desde 05/12/2026). */
export const biPath = (tab: string = 'overview') => `/app/reports?tab=bi&view=${tab}`;

/** Endereços antigos (/app/dashboards/:tab) seguem para o Business Intelligence dentro de Relatórios. */
export default function DashboardsPage() {
  const { tab = 'overview' } = useParams();
  return <Navigate to={biPath((BI_TABS as readonly string[]).includes(tab) ? tab : 'overview')} replace />;
}

/** Business Intelligence (doc 01 §3.17): Visão geral | Gestão estratégica | Estatísticas pessoais. */
export function DashboardsPanel({ tab }: { tab: Tab }) {
  return (
    <>
      <div className="stack-sm">
        <Tabs<Tab>
          value={tab}
          renderLink={(item, props, content) => (
            <Link to={biPath(item.key)} {...props}>
              {content}
            </Link>
          )}
          items={[
            { key: 'overview', label: 'Visão geral', icon: <Icon name="th-large" /> },
            { key: 'strategic', label: 'Gestão estratégica', icon: <Icon name="chart-line" /> },
            { key: 'personal', label: 'Estatísticas pessoais', icon: <Icon name="circle-user" /> },
            { key: 'compare', label: 'Comparativo', icon: <Icon name="chart-line" /> },
          ]}
        />
        <div style={{ marginTop: 'var(--space-4)' }}>
          {tab === 'overview' && <OverviewTab />}
          {tab === 'strategic' && <StrategicTab />}
          {tab === 'personal' && <PersonalTab />}
          {tab === 'compare' && <CompareTab />}
        </div>
      </div>
    </>
  );
}

function Variation({ v }: { v: number }) {
  return (
    <span
      className={v > 0 ? dash.variationUp : v < 0 ? dash.variationDown : 'text-muted-foreground'}
      title="Comparado ao mês anterior"
    >
      {variationText(v)}
      <span className="sr-only"> comparado ao mês anterior</span>
    </span>
  );
}

function OverviewTab() {
  const [filters, setFilters] = useState<DashboardFilterValue>({ period: '', people: [], client: null });
  const { client } = filters;
  const [period, setPeriod] = useState('30');
  const [gran, setGran] = useState<'weekly' | 'monthly'>('weekly');
  const q = useQuery({
    queryKey: ['dashboards', 'overview', client?.id, period],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      api.get<Overview>('/dashboards/overview', { clientId: client?.id, period }, { signal }),
  });
  const d = q.data;
  if (q.isError) return <ErrorCard error={q.error} onRetry={() => q.refetch()} />;
  return (
    <>
      <DashboardToolbar>
        <DashboardFilters title="Filtros da visão geral" client value={filters} onChange={setFilters} />
      </DashboardToolbar>
      <div className={dash.grid}>
        <ByResponsibleCard
          title="Atividades atrasadas do escritório"
          loading={q.isLoading}
          emptyText="Nenhuma atividade atrasada."
          totals={d?.overdue.totals}
          rows={d?.overdue.byResponsible}
        />
        <ChartCard
          title="Movimentação de processos do escritório"
          data={
            d && (
              <ChartData
                caption="Movimentação de processos do escritório"
                rows={d.movement[gran]}
                columns={[
                  ['label', 'Período'],
                  ['count', 'Andamentos'],
                ]}
              />
            )
          }
          loading={q.isLoading}
          empty={!!d && d.movement.active === 0}
          emptyText="Nenhum processo ativo"
          filters={
            <>
              <div style={{ width: 170 }}>
                <Select
                  aria-label="Período"
                  value={period}
                  onChange={(e) => setPeriod(e.target.value)}
                  options={[
                    { value: '30', label: 'Últimos 30 dias' },
                    { value: '60', label: 'Últimos 60 dias' },
                    { value: '90', label: 'Últimos 90 dias' },
                  ]}
                />
              </div>
              <Segmented
                value={gran}
                onChange={setGran}
                ariaLabel="Agrupamento"
                options={[
                  { value: 'weekly', label: 'Por semana' },
                  { value: 'monthly', label: 'Por mês' },
                ]}
              />
            </>
          }
          kpis={
            d && (
              <div className={dash.kpis}>
                <div className={dash.kpi}>
                  <span className={dash.kpiLabel}>Com movimentação</span>
                  <span className={dash.kpiValue}>{d.movement.withMovement.toLocaleString('pt-BR')}</span>
                </div>
                <div className={dash.kpi}>
                  <span className={dash.kpiLabel}>Sem movimentação</span>
                  <span className={dash.kpiValue}>{d.movement.withoutMovement.toLocaleString('pt-BR')}</span>
                </div>
              </div>
            )
          }
        >
          {d && (
            <PeriodChart data={d.movement[gran]}>
              <Bar
                dataKey="count"
                name="Andamentos"
                fill="var(--chart-3)"
                maxBarSize={32}
                radius={[4, 4, 0, 0]}
              />
            </PeriodChart>
          )}
        </ChartCard>
        <ChartCard
          className="col-span-full"
          title="Processos do escritório"
          description="Ativos ao fim de cada mês."
          loading={q.isLoading}
        >
          {d && (
            <div className="flex flex-wrap items-baseline justify-between gap-x-8 gap-y-2">
              <ul className="m-0 flex list-none flex-wrap items-baseline gap-x-8 gap-y-2 p-0">
                {d.matters.months.map((m) => (
                  <li key={m.key} className="flex items-baseline gap-2">
                    <span className="text-sm text-muted-foreground">{m.label}</span>
                    <span className={dash.kpiValue}>{m.count.toLocaleString('pt-BR')}</span>
                    <span className="text-sm">
                      <Variation v={m.variation} />
                    </span>
                  </li>
                ))}
              </ul>
              <p className="m-0 text-sm text-muted-foreground">
                Hoje: {plural(d.matters.lawsuits, 'processo judicial ativo', 'processos judiciais ativos')} e{' '}
                {plural(d.matters.cases, 'extrajudicial', 'extrajudiciais')}.
              </p>
            </div>
          )}
        </ChartCard>
      </div>
    </>
  );
}

function StrategicTab() {
  const [filters, setFilters] = useState<DashboardFilterValue>({ period: 'month', people: [], client: null });
  const { period } = filters;
  const ids = filters.people.map((r) => r.id);
  const q = useQuery({
    queryKey: ['dashboards', 'strategic', period, ids],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      api.get<Strategic>('/dashboards/strategic', { period, responsibleIds: ids.join(',') }, { signal }),
  });
  const d = q.data;
  if (q.isError) return <ErrorCard error={q.error} onRetry={() => q.refetch()} />;
  // O período escolhido na barra, repetido sob o título de cada gráfico que depende dele ("Este mês.").
  const periodText = d && `${d.period.label}.`;
  return (
    <>
      <DashboardToolbar>
        <DashboardFilters
          title="Filtros da gestão estratégica"
          periods={PERIOD_OPTIONS}
          defaultPeriod="month"
          people
          value={filters}
          onChange={setFilters}
        />
      </DashboardToolbar>
      <div className={dash.grid}>
        <ChartCard
          title="Movimentação por responsável"
          description={periodText}
          data={
            d && (
              <ChartData
                caption="Movimentação por responsável"
                rows={d.movementByResponsible.items}
                columns={[
                  ['name', 'Responsável'],
                  ['count', 'Andamentos'],
                ]}
              />
            )
          }
          loading={q.isLoading}
          empty={!!d && (d.movementByResponsible.insufficient || d.movementByResponsible.items.length === 0)}
          emptyText={
            d?.movementByResponsible.insufficient
              ? 'São necessários ao menos 3 responsáveis com processos ativos.'
              : 'Nenhuma movimentação no período'
          }
        >
          {d && <RankingChart rows={d.movementByResponsible.items} dataKey="count" name="Andamentos" />}
        </ChartCard>
        <ByResponsibleCard
          title="Atividades a concluir por responsável"
          description={periodText}
          loading={q.isLoading}
          emptyText="Nenhuma atividade a concluir no período"
          totals={d?.toDoByResponsible.totals}
          rows={d?.toDoByResponsible.items}
        />
        <ChartCard
          title="Distribuição de processos ativos por responsável"
          description={
            d
              ? `${d.activeMattersByResponsible.total.toLocaleString('pt-BR')} processos ativos, independentemente do período.`
              : undefined
          }
          data={
            d && (
              <ChartData
                caption="Distribuição de processos ativos"
                rows={d.activeMattersByResponsible.items}
                columns={[
                  ['name', 'Responsável'],
                  ['count', 'Processos'],
                  ['pct', 'Percentual'],
                ]}
              />
            )
          }
          loading={q.isLoading}
          empty={!!d && d.activeMattersByResponsible.total === 0}
          emptyText="Nenhum processo ativo"
        >
          {d &&
            (d.activeMattersByResponsible.items.length > SERIES.length ? (
              <ShareList items={d.activeMattersByResponsible.items} unit="processos" />
            ) : (
              <div className="h-[220px] w-full min-w-0">
                {/* A legenda lê o nome de cada fatia na config do gráfico. */}
                <ChartContainer
                  config={Object.fromEntries(
                    d.activeMattersByResponsible.items.map((item) => [item.name, { label: item.name }]),
                  )}
                  className="h-full w-full aspect-auto"
                >
                  <PieChart>
                    <Pie
                      data={d.activeMattersByResponsible.items}
                      dataKey="count"
                      nameKey="name"
                      innerRadius={50}
                      outerRadius={85}
                      paddingAngle={d.activeMattersByResponsible.items.length > 1 ? 2 : 0}
                    >
                      {d.activeMattersByResponsible.items.map((item, i) => (
                        <Cell
                          key={i}
                          fill={SERIES[i]}
                          role="img"
                          aria-label={`${item.name}: ${item.count} processos (${item.pct}%)`}
                        />
                      ))}
                    </Pie>
                    <ChartTooltip
                      content={<ChartTooltipContent />}
                      formatter={(v, _n, p) => [
                        `${Number(v)} (${(p?.payload as { pct: number })?.pct ?? 0}%)`,
                        'Processos',
                      ]}
                    />
                    <ChartLegend content={<ChartLegendContent nameKey="name" />} />
                  </PieChart>
                </ChartContainer>
              </div>
            ))}
        </ChartCard>
        <ByResponsibleCard
          title="Atividades concluídas por responsável"
          description={periodText}
          loading={q.isLoading}
          emptyText="Nenhuma atividade concluída no período"
          totals={d?.doneByResponsible.totals}
          rows={d?.doneByResponsible.items}
        />
        <ChartCard
          className="col-span-full"
          title="Processos cadastrados e encerrados"
          description="Últimos 6 meses."
          data={
            d && (
              <ChartData
                caption="Processos cadastrados e encerrados"
                rows={d.mattersCreatedClosed}
                columns={[
                  ['label', 'Período'],
                  ['created', 'Cadastrados'],
                  ['closed', 'Encerrados'],
                ]}
              />
            )
          }
          loading={q.isLoading}
          empty={!!d && d.mattersCreatedClosed.every((m) => !m.created && !m.closed)}
        >
          {d && (
            <PeriodChart
              data={d.mattersCreatedClosed}
              config={{ created: { label: 'Cadastrados' }, closed: { label: 'Encerrados' } }}
              barGap={2}
            >
              <ChartLegend content={<ChartLegendContent />} />
              <Bar
                dataKey="created"
                name="Cadastrados"
                fill="var(--chart-2)"
                maxBarSize={24}
                radius={[4, 4, 0, 0]}
              />
              <Bar
                dataKey="closed"
                name="Encerrados"
                fill="var(--chart-5)"
                maxBarSize={24}
                radius={[4, 4, 0, 0]}
              />
            </PeriodChart>
          )}
        </ChartCard>
      </div>
    </>
  );
}

function PersonalTab() {
  const q = useQuery({
    queryKey: ['dashboards', 'personal'],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      api.get<Personal>('/dashboards/personal', undefined, { signal }),
  });
  const d = q.data;
  if (q.isError) return <ErrorCard error={q.error} onRetry={() => q.refetch()} />;
  return (
    <>
      <DashboardToolbar />
      <ChartCard
        title="Atividades concluídas de sua responsabilidade"
        description="Últimos 12 meses."
        data={
          d && (
            <ChartData
              caption="Atividades concluídas de sua responsabilidade"
              rows={d.months}
              columns={[
                ['label', 'Mês'],
                ['DEADLINE', 'Prazos'],
                ['HEARING', 'Audiências'],
                ['EVENT', 'Eventos'],
                ['TASK', 'Tarefas'],
                ['total', 'Total'],
              ]}
            />
          )
        }
        loading={q.isLoading}
        empty={!!d && d.totals.total === 0}
        emptyText="Você ainda não concluiu atividades nos últimos 12 meses"
        kpis={d && <TypeKpis totals={d.totals} />}
      >
        {d && (
          <PeriodChart data={d.months}>
            {TYPE_ORDER.map((t) => (
              <Bar
                key={t}
                dataKey={t}
                name={ACTIVITY_TYPE_LABEL[t]}
                stackId="a"
                fill={TYPE_COLOR[t]}
                maxBarSize={32}
              />
            ))}
          </PeriodChart>
        )}
      </ChartCard>
    </>
  );
}
