import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@orvya/ui/shadcn/chart';
import { TYPE_COLOR, TYPE_PLURAL } from '@/lib/activityAppearance';
import { useState, type ComponentProps, type ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, LabelList, XAxis, YAxis } from 'recharts';
import { ACTIVITY_TYPE_LABEL } from '@orvya/shared';
import {
  Autocomplete,
  Card,
  EmptyState,
  FilterChoice,
  FilterItems,
  type FilterField,
  Icon,
  CircleIconButton,
  MultiAutocomplete,
  Skeleton,
  Table,
  COLUMN_WIDTH,
  type AcOption,
} from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { suggest } from '@/lib/lookups';

type ActType = 'TASK' | 'EVENT' | 'DEADLINE' | 'HEARING';
export interface Totals {
  TASK: number;
  EVENT: number;
  DEADLINE: number;
  HEARING: number;
  total: number;
}
export interface ByResp extends Totals {
  userId: string;
  name: string;
}

/** Ordem dos contadores no original: Prazos / Audiências / Eventos / Tarefas. */
export const TYPE_ORDER: ActType[] = ['DEADLINE', 'HEARING', 'EVENT', 'TASK'];
/** Uma cor por série, sem repetir; acima disso a distribuição vira lista (`ShareList`). */
export const SERIES = [
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
];

/** Classes compartilhadas pelas telas de estatísticas. */
export const dash = {
  grid: 'grid grid-cols-2 items-start gap-4 max-lg:grid-cols-1',
  topbar: 'mb-4 flex flex-wrap items-center justify-between gap-3',
  filters: 'flex flex-wrap items-center gap-2',
  chart: 'h-[240px] w-full min-w-0',
  kpis: 'flex flex-wrap items-baseline gap-x-5 gap-y-1',
  kpi: 'flex items-baseline gap-1.5',
  kpiLabel: 'flex items-center gap-1 text-sm text-muted-foreground',
  kpiValue: 'text-base font-semibold tabular-nums',
  variationUp: 'font-normal text-primary-text',
  variationDown: 'font-normal text-destructive',
};

export const axis = { tick: { fill: 'var(--muted-foreground)' }, stroke: 'var(--input)' };
/** Valor no fim da barra horizontal; dispensa eixo X e grade. */
const endLabel = { position: 'right' as const, fill: 'var(--foreground)', fontSize: 12 };
/** Altura das barras horizontais: uma linha de ~30px por responsável. */
const rowsHeight = (rows: number) => Math.max(96, rows * 30 + 16);

/** Filtros aplicados de uma tela de estatísticas. */
export interface DashboardFilterValue {
  period: string;
  people: AcOption[];
  client: AcOption | null;
}

/**
 * Filtros das telas de estatísticas, lado a lado na barra (`FilterItems`): período (o padrão da tela não conta como
 * filtro), responsáveis e cliente, cada um com o próprio painel e aplicado na hora. Só aparecem os que a tela usa
 * (`periods`, `people`, `client`).
 */
export function DashboardFilters({
  title,
  periods,
  defaultPeriod = '',
  people = false,
  client = false,
  value,
  onChange,
}: {
  title: string;
  periods?: { value: string; label: string }[];
  defaultPeriod?: string;
  people?: boolean;
  client?: boolean;
  value: DashboardFilterValue;
  onChange: (next: DashboardFilterValue) => void;
}) {
  const fields: FilterField[] = [];
  if (periods)
    fields.push({
      key: 'period',
      title: 'Período',
      value:
        value.period !== defaultPeriod
          ? (periods.find((p) => p.value === value.period)?.label ?? value.period)
          : '',
      onClear: () => onChange({ ...value, period: defaultPeriod }),
      children: (
        <FilterChoice
          label="Período"
          options={periods}
          value={value.period}
          onChange={(period) => onChange({ ...value, period })}
        />
      ),
    });
  if (people)
    fields.push({
      key: 'people',
      title: 'Responsáveis',
      value: value.people.map((person) => person.label).join(', '),
      onClear: () => onChange({ ...value, people: [] }),
      children: (
        <MultiAutocomplete
          aria-label="Responsáveis"
          placeholder="Todos os responsáveis"
          values={value.people}
          onChange={(next) => onChange({ ...value, people: next })}
          load={suggest('user')}
        />
      ),
    });
  if (client)
    fields.push({
      key: 'client',
      title: 'Cliente',
      value: value.client?.label,
      onClear: () => onChange({ ...value, client: null }),
      children: (
        <Autocomplete
          aria-label="Cliente"
          placeholder="Todos os clientes"
          value={value.client}
          onChange={(next) => onChange({ ...value, client: next })}
          load={suggest('client')}
        />
      ),
    });
  return (
    <div role="group" aria-label={title} className="min-w-0">
      <FilterItems
        fields={fields}
        onClear={() => onChange({ period: periods ? defaultPeriod : value.period, people: [], client: null })}
      />
    </div>
  );
}

/** Barra dos filtros. Sem o "Atualizado às…" desde 05/12/2026. */
export function DashboardToolbar({ children }: { children?: ReactNode }) {
  return (
    <div className={dash.topbar}>
      <div className={cn(dash.filters, 'min-w-0 flex-1')}>{children}</div>
    </div>
  );
}

/** Card padrão de indicador: título, alternância gráfico ↔ tabela, indicadores, filtros e vazio. */
export function ChartCard({
  title,
  description,
  filters,
  kpis,
  children,
  loading,
  empty,
  emptyText,
  className,
  data,
}: {
  title: string;
  description?: string;
  filters?: ReactNode;
  /** Indicadores exibidos acima do gráfico e da tabela. */
  kpis?: ReactNode;
  children?: ReactNode;
  loading?: boolean;
  empty?: boolean;
  emptyText?: ReactNode;
  className?: string;
  /** Tabela com os mesmos dados do gráfico, mostrada no lugar dele. */
  data?: ReactNode;
}) {
  const [table, setTable] = useState(false);
  const ready = !loading && !empty;
  return (
    <Card compact className={className}>
      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="m-0 text-base">{title}</h2>
            {description && <p className="m-0 text-sm text-muted-foreground">{description}</p>}
          </div>
          {ready && data && (
            <CircleIconButton
              label={table ? 'Ver gráfico' : 'Ver dados em tabela'}
              size="icon-sm"
              aria-pressed={table}
              onClick={() => setTable((v) => !v)}
            >
              <Icon name={table ? 'chart-bar' : 'table'} />
            </CircleIconButton>
          )}
        </div>
        {filters && <div className={dash.filters}>{filters}</div>}
        {loading ? (
          <Skeleton height={220} />
        ) : empty ? (
          <EmptyState compact illustration="chart" title={emptyText ?? 'Ainda não há dados para exibir'} />
        ) : (
          <>
            {kpis}
            {table && data ? data : children}
          </>
        )}
      </div>
    </Card>
  );
}

/** Total em destaque e um contador por tipo; o ponto colorido serve de legenda do gráfico. */
export function TypeKpis({ totals }: { totals: Totals }) {
  return (
    <div className={dash.kpis}>
      <div className={dash.kpi}>
        <span className="text-sm text-muted-foreground">Total</span>
        <span className="text-lg font-semibold tabular-nums">{totals.total.toLocaleString('pt-BR')}</span>
      </div>
      {TYPE_ORDER.map((t) => (
        <div key={t} className={dash.kpi}>
          <span className={dash.kpiLabel}>
            <span
              className="inline-block size-2.5 rounded-full"
              style={{ background: TYPE_COLOR[t] }}
              aria-hidden
            />
            {TYPE_PLURAL[t]}
          </span>
          <span className={cn(dash.kpiValue, !totals[t] && 'font-normal text-muted-foreground')}>
            {totals[t].toLocaleString('pt-BR')}
          </span>
        </div>
      ))}
    </div>
  );
}

/** Barras horizontais, uma linha por nome, sem eixo X nem grade; as séries vêm de quem chama. */
function RowsChart({ rows, children }: { rows: object[]; children: ReactNode }) {
  return (
    <div style={{ width: '100%', height: rowsHeight(rows.length) }}>
      <ChartContainer config={{}} className="h-full w-full aspect-auto">
        <BarChart
          data={rows}
          layout="vertical"
          margin={{ left: 0, right: 32, top: 0, bottom: 0 }}
          barCategoryGap={6}
        >
          <XAxis type="number" hide allowDecimals={false} />
          <YAxis
            type="category"
            dataKey="name"
            width={130}
            axisLine={false}
            tickLine={false}
            tick={axis.tick}
          />
          <ChartTooltip content={<ChartTooltipContent />} cursor={{ fill: 'var(--muted)' }} />
          {children}
        </BarChart>
      </ChartContainer>
    </div>
  );
}

/** Colunas por período (`label`), com a grade e os eixos comuns; a legenda e as séries vêm de quem chama. */
export function PeriodChart({
  config = {},
  children,
  ...chart
}: {
  config?: ChartConfig;
  data: object[];
  barGap?: number;
  children: ReactNode;
}) {
  return (
    <div className={dash.chart}>
      <ChartContainer config={config} className="h-full w-full aspect-auto">
        <BarChart {...chart} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
          {/* Só linhas horizontais: guiam a leitura das barras verticais sem poluir. */}
          <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="var(--border)" />
          <XAxis dataKey="label" {...axis} />
          <YAxis allowDecimals={false} {...axis} />
          <ChartTooltip content={<ChartTooltipContent />} />
          {children}
        </BarChart>
      </ChartContainer>
    </div>
  );
}

/** Barras horizontais empilhadas por tipo de atividade, uma linha por responsável, com o total no fim. */
function ByResponsibleChart({ rows }: { rows: ByResp[] }) {
  return (
    <RowsChart rows={rows}>
      {TYPE_ORDER.map((t, i) => (
        <Bar
          key={t}
          dataKey={t}
          name={ACTIVITY_TYPE_LABEL[t]}
          stackId="a"
          fill={TYPE_COLOR[t]}
          maxBarSize={20}
        >
          {i === TYPE_ORDER.length - 1 && <LabelList dataKey="total" {...endLabel} />}
        </Bar>
      ))}
    </RowsChart>
  );
}

function ByResponsibleTable({ rows }: { rows: ByResp[] }) {
  return (
    <Table
      caption="Atividades por responsável e tipo"
      rows={rows}
      rowKey={(row) => row.userId}
      columns={[
        {
          key: 'name',
          header: 'Responsável',
          width: COLUMN_WIDTH.person,
          render: (row) => <span className="list-title">{row.name}</span>,
        },
        ...TYPE_ORDER.map((type) => ({
          key: type,
          header: TYPE_PLURAL[type],
          render: (row: ByResp) => row[type],
        })),
        { key: 'total', header: 'Total', render: (row) => row.total },
      ]}
    />
  );
}

/** Card das atividades por responsável: contadores por tipo, gráfico e tabela dos mesmos dados. */
export function ByResponsibleCard({
  totals,
  rows,
  ...card
}: Pick<ComponentProps<typeof ChartCard>, 'title' | 'description' | 'loading' | 'emptyText'> & {
  totals?: Totals;
  rows?: ByResp[];
}) {
  return (
    <ChartCard
      {...card}
      empty={totals?.total === 0}
      kpis={totals && <TypeKpis totals={totals} />}
      data={rows && <ByResponsibleTable rows={rows} />}
    >
      {rows && <ByResponsibleChart rows={rows} />}
    </ChartCard>
  );
}

/** Uma barra horizontal por item, com o valor no fim (ex.: andamentos por responsável). */
export function RankingChart({ rows, dataKey, name }: { rows: object[]; dataKey: string; name: string }) {
  return (
    <RowsChart rows={rows}>
      <Bar dataKey={dataKey} name={name} fill="var(--chart-3)" maxBarSize={20} radius={[0, 4, 4, 0]}>
        <LabelList dataKey={dataKey} {...endLabel} />
      </Bar>
    </RowsChart>
  );
}

/** Participação de cada item no total: nome, barra proporcional, quantidade e percentual. */
export function ShareList({
  items,
  unit,
}: {
  items: { userId: string; name: string; count: number; pct: number }[];
  unit: string;
}) {
  return (
    <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
      {items.map((item) => (
        <li
          key={item.userId}
          className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_auto] items-center gap-3 text-sm"
          aria-label={`${item.name}: ${item.count} ${unit} (${item.pct}%)`}
        >
          <span className="truncate text-muted-foreground" title={item.name}>
            {item.name}
          </span>
          <span className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
            <span
              className="block h-full rounded-full bg-[var(--chart-3)]"
              style={{ width: `${item.pct}%` }}
            />
          </span>
          <span className="tabular-nums" aria-hidden>
            <strong>{item.count.toLocaleString('pt-BR')}</strong>{' '}
            <span className="text-muted-foreground">({item.pct.toLocaleString('pt-BR')}%)</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

export function ChartData<T extends object>({
  rows,
  columns,
  caption,
}: {
  rows: T[];
  columns: [string, string][];
  caption: string;
}) {
  const items: Record<string, unknown>[] = rows.map((row) => Object.fromEntries(Object.entries(row)));
  return (
    <Table<Record<string, unknown>>
      caption={caption}
      rows={items}
      rowKey={(row) => String(row.userId ?? row.key ?? row.name ?? row.label)}
      columns={columns.map(([key, header]) => ({
        key,
        header,
        render: (row) =>
          typeof row[key] === 'number' ? Number(row[key]).toLocaleString('pt-BR') : String(row[key] ?? '—'),
      }))}
    />
  );
}
