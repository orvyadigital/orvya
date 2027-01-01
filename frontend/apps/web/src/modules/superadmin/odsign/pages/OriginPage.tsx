import {
  Card,
  EmptyState,
  Field,
  FormRow,
  Icon,
  PageHeader,
  Select,
  Table,
  Tabs,
  type Column,
} from '@orvya/ui';
import { date, dateTime, money } from '@/lib/format';
import { useUrlTab } from '../../kit';
import { SummaryStats } from '../../pages/acquisition/SummaryStats';
import { useOdsPage } from '../client';
import { OdsLoad, useOdsFilters } from '../ui';
import { AdSpendCard, type AdSpend } from '../plans/AdSpendCard';
import { ClickIdsCard, type AdConversions } from '../plans/ClickIdsCard';
import { DownloadButton } from '../plans/common';

interface OriginRow {
  key: string;
  visits: number;
  signups: number;
  accounts: number;
  activated: number;
  completed: number;
  paying: number;
  revenue: number;
  mrr: number;
  /** Só nos agrupamentos com gasto informado; os demais vêm nulos. */
  spend: number | null;
  cpa: number | null;
  cac: number | null;
}
interface UnfinishedSignup {
  id: number;
  created_at: string | null;
  /** Já vem mascarado do ODSign. */
  email: string;
  name: string | null;
  step: string;
  origin: string | null;
}
interface Choice {
  value: string;
  label: string;
}
interface Props {
  filters: { period: string; dimension: string };
  range: { from: string; to: string };
  periods: Choice[];
  dimensions: Choice[];
  funnel: { rows: OriginRow[]; totals: OriginRow };
  spend: AdSpend[];
  unfinished: UnfinishedSignup[];
  conversions: AdConversions;
}

const number = (n: number) => n.toLocaleString('pt-BR');
const moneyOrDash = (value: number | null) => (value === null ? '—' : money(value));
const labelOf = (options: Choice[], value: string) => options.find((o) => o.value === value)?.label ?? value;

const NUMBERS: { key: string; header: string; render: (r: OriginRow) => string }[] = [
  { key: 'visits', header: 'Visitas', render: (r) => number(r.visits) },
  { key: 'signups', header: 'Cadastros iniciados', render: (r) => number(r.signups) },
  { key: 'accounts', header: 'Contas', render: (r) => number(r.accounts) },
  { key: 'activated', header: 'Ativação', render: (r) => number(r.activated) },
  { key: 'completed', header: '1º concluído', render: (r) => number(r.completed) },
  { key: 'paying', header: 'Pagantes', render: (r) => number(r.paying) },
  { key: 'revenue', header: 'Receita', render: (r) => money(r.revenue) },
  { key: 'mrr', header: 'Receita mensal', render: (r) => money(r.mrr) },
  { key: 'spend', header: 'Gasto', render: (r) => moneyOrDash(r.spend) },
  { key: 'cac', header: 'Custo por cliente', render: (r) => moneyOrDash(r.cac) },
];

function FunnelTable({
  title,
  rows,
  totals,
  refreshing,
}: {
  title: string;
  rows: OriginRow[];
  totals: OriginRow;
  refreshing: boolean;
}) {
  type Line = OriginRow & { id: string; total: boolean };
  const lines: Line[] = rows.length
    ? [
        ...rows.map((r) => ({ ...r, id: `linha:${r.key}`, total: false })),
        { ...totals, id: 'total', total: true },
      ]
    : [];
  const columns: Column<Line>[] = [
    {
      key: 'origin',
      header: title,
      render: (r) => (
        <span className={`[overflow-wrap:anywhere] ${r.total ? 'font-semibold' : 'font-medium'}`}>
          {r.key}
        </span>
      ),
    },
    ...NUMBERS.map(({ key, header, render }): Column<Line> => ({
      key,
      header,
      align: 'right',
      render: (r) => (
        <span className={`whitespace-nowrap tabular-nums ${r.total ? 'font-semibold' : ''}`}>
          {render(r)}
        </span>
      ),
    })),
  ];
  return (
    <Table
      caption="Funil por origem"
      columns={columns}
      rows={lines}
      rowKey={(r) => r.id}
      refreshing={refreshing}
      empty={
        <EmptyState
          compact
          title="Nada no período"
          description="Ainda não há visitas medidas nem contas criadas neste período."
        />
      }
    />
  );
}

const UNFINISHED_COLUMNS: Column<UnfinishedSignup>[] = [
  {
    key: 'who',
    header: 'Quem',
    render: (s) => (
      <div className="min-w-0 [overflow-wrap:anywhere]">
        <span className="font-medium">{s.name ?? s.email}</span>
        <p className="m-0 text-xs text-muted-foreground">
          {[s.name && s.email, s.origin ?? (s.name ? null : 'sem origem')].filter(Boolean).join(' · ')}
        </p>
      </div>
    ),
  },
  { key: 'step', header: 'Parou em', render: (s) => s.step },
  { key: 'when', header: 'Quando', render: (s) => dateTime(s.created_at) || '—' },
];

/**
 * Aquisição do ODSign, com as abas do Orvya: a visão geral (de onde vêm as visitas, as contas e os clientes pagantes, com
 * a receita e o custo por cliente) e as conversões de anúncios (o gasto digitado e o que volta ao Google Ads).
 */
export default function OriginPage() {
  const f = useOdsFilters(['period', 'dimension'] as const);
  const q = useOdsPage<Props>('/origem', f.query);
  const [tab, setTab] = useUrlTab(['overview', 'conversions'] as const);
  return (
    <>
      <PageHeader
        title="Aquisição"
        subtitle="De onde vêm as contas e o que volta para as plataformas de anúncios."
      />
      <Tabs
        ariaLabel="Seções de aquisição"
        className="mb-5"
        value={tab}
        onChange={setTab}
        items={[
          { key: 'overview', label: 'Visão geral', icon: <Icon name="th-large" /> },
          { key: 'conversions', label: 'Conversões de anúncios', icon: <Icon name="bullseye-pointer" /> },
        ]}
      />
      <OdsLoad query={q}>
        {({ filters, range, periods, dimensions, funnel, spend, unfinished, conversions }) => {
          const t = funnel.totals;
          if (tab === 'conversions')
            return (
              <div className="grid items-start gap-5 xl:grid-cols-2">
                <AdSpendCard spend={spend} />
                <ClickIdsCard conversions={conversions} />
              </div>
            );
          return (
            <div className="flex flex-col gap-5">
              <Card title="Resumo do período" meta={`${date(range.from)} a ${date(range.to)}`}>
                <div className="flex flex-col gap-5">
                  <FormRow cols={2} className="max-w-xl">
                    <Field label="Período" htmlFor="origin-period">
                      <Select
                        id="origin-period"
                        value={filters.period}
                        options={periods}
                        onChange={(e) => f.set({ period: e.target.value })}
                      />
                    </Field>
                  </FormRow>
                  <SummaryStats
                    items={[
                      ['Visitas', number(t.visits)],
                      ['Cadastros iniciados', number(t.signups)],
                      ['Contas', number(t.accounts)],
                      ['Ativação', number(t.activated)],
                      ['1º concluído', number(t.completed)],
                      ['Pagantes', number(t.paying)],
                      ['Receita mensal', money(t.mrr)],
                      ['Custo por cliente', moneyOrDash(t.cac)],
                    ]}
                  />
                  <p className="m-0 text-xs text-muted-foreground">
                    As contas são as criadas no período, com os marcos até hoje. Ativação é o primeiro envio a
                    outra pessoa.
                  </p>
                </div>
              </Card>
              <Card
                title="Funil por origem"
                action={
                  <div className="flex flex-wrap items-center gap-2">
                    <label htmlFor="origin-dimension" className="text-sm text-muted-foreground">
                      Agrupar por
                    </label>
                    <div className="w-56 max-w-full">
                      <Select
                        id="origin-dimension"
                        value={filters.dimension}
                        options={dimensions}
                        onChange={(e) => f.set({ dimension: e.target.value })}
                      />
                    </div>
                    <DownloadButton
                      path="/origem/exportar"
                      query={filters}
                      name={`origem-${filters.dimension}-${range.from}-a-${range.to}.csv`}
                      label="Exportar CSV"
                    />
                  </div>
                }
              >
                <FunnelTable
                  title={labelOf(dimensions, filters.dimension)}
                  rows={funnel.rows}
                  totals={t}
                  refreshing={q.isPlaceholderData}
                />
              </Card>
              <Card
                title="Cadastros não concluídos"
                meta="Dos últimos 7 dias (depois disso, os dados do cadastro são apagados)."
              >
                <Table
                  caption="Cadastros não concluídos"
                  columns={UNFINISHED_COLUMNS}
                  rows={unfinished}
                  rowKey={(s) => String(s.id)}
                  empty={
                    <p className="m-0 text-sm text-muted-foreground">
                      Nenhum cadastro parado nos últimos 7 dias.
                    </p>
                  }
                />
              </Card>
            </div>
          );
        }}
      </OdsLoad>
    </>
  );
}
