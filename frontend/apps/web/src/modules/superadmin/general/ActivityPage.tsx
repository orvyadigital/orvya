import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  Avatar,
  Badge,
  COLUMN_WIDTH,
  EmptyState,
  PageHeader,
  Segmented,
  Table,
  Toolbar,
  type Column,
} from '@orvya/ui';
import { api } from '@/lib/api';
import { dateTime, relative } from '@/lib/format';
import type { AuditItem } from '../components/shared';
import { platformDay } from '../format';
import { odsData, type OdsPage } from '../odsign/client';
import { odsPath } from '../odsign/paths';
import { activityPath } from '../paths';
import type { OdsActivity } from '../odsign/shared/types';
import { useOdsFilters } from '../odsign/ui';
import type { AdminPage } from '../ui';
import { AppBadge, ListTail, OdsMissing, useBothApps, useOdsAvailable, type App } from './shared';

interface Row {
  key: string;
  app: App;
  sortAt: string;
  who: string;
  email: string | null;
  avatar: string | null;
  what: ReactNode;
  /** Quem fez estava no lugar do cliente, pelo atendimento. */
  support: boolean;
}

const PERIODS = [
  { value: 'today', label: 'Hoje', days: 0 },
  { value: '7d', label: '7 dias', days: 7 },
  { value: '30d', label: '30 dias', days: 30 },
] as const;
type Period = (typeof PERIODS)[number]['value'];

const fromOrvya = (r: AuditItem): Row => ({
  key: `orvya:${r.id}`,
  app: 'orvya',
  sortAt: r.createdAt,
  who: r.actor?.name ?? 'Sistema',
  email: r.actor?.email ?? null,
  avatar: null,
  what: (
    <>
      {r.summary ?? r.actionLabel ?? r.action}
      {r.tenant && <span className="block text-xs text-muted-foreground">{r.tenant.name}</span>}
    </>
  ),
  support: !!r.impersonator,
});
/** O ODSign conta o que a pessoa fez em seguida ao nome dela; aqui, numa coluna própria, a frase começa sozinha. */
const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const fromOds = (l: OdsActivity & { email: string | null }): Row => ({
  key: `odsign:${l.id}`,
  app: 'odsign',
  sortAt: l.created_at,
  who: l.user,
  email: l.email,
  avatar: l.avatar_url,
  what: sentence(
    l.target_label === null
      ? l.action_label
      : [l.action_label, l.target_label, l.description].filter(Boolean).join(' '),
  ),
  support: l.impersonated,
});

const COLUMNS: Column<Row>[] = [
  { key: 'app', header: 'App', width: COLUMN_WIDTH.short, render: (r) => <AppBadge app={r.app} /> },
  {
    key: 'when',
    header: 'Quando',
    width: COLUMN_WIDTH.dateTime,
    render: (r) => (
      <span className="whitespace-nowrap">
        {relative(r.sortAt)}
        <span className="block text-xs text-muted-foreground">{dateTime(r.sortAt)}</span>
      </span>
    ),
  },
  {
    key: 'who',
    header: 'Quem',
    width: COLUMN_WIDTH.person,
    render: (r) => (
      <span className="flex items-center gap-3 lg:min-w-48">
        <Avatar name={r.who} src={r.avatar ?? undefined} decorative />
        <span className="min-w-0">
          <span className="block">{r.who}</span>
          {r.email && <span className="block truncate text-xs text-muted-foreground">{r.email}</span>}
        </span>
      </span>
    ),
  },
  {
    key: 'what',
    header: 'Atividade',
    render: (r) => (
      <div className="[overflow-wrap:anywhere]">
        {r.what} {r.support && <Badge tone="warning">acesso de atendimento</Badge>}
      </div>
    ),
  },
];

/** O que foi feito nos dois apps, do mais novo para o mais antigo. Filtros e detalhes ficam nas Atividades de cada um. */
export default function ActivityPage() {
  const f = useOdsFilters(['period'] as const);
  const ods = useOdsAvailable();
  const period: Period = PERIODS.find((p) => p.value === f.values.period)?.value ?? '7d';
  const list = useBothApps<Row>(
    ['activity', period],
    {
      orvya: async (page, signal) => {
        const days = PERIODS.find((p) => p.value === period)!.days;
        const r = await api.get<AdminPage<AuditItem>>(
          '/superadmin/audit-logs',
          { page, pageSize: 25, from: platformDay(days), to: platformDay() },
          { signal },
        );
        return { rows: r.data.map(fromOrvya), hasMore: r.page * r.pageSize < r.total };
      },
      odsign: async (page, signal) => {
        const { props } = await api.get<{
          props: { logs: OdsPage<OdsActivity & { email: string | null }> };
        }>(odsData('/atividades'), { page, period }, { signal });
        const { data, meta } = props.logs;
        return { rows: data.map(fromOds), hasMore: meta.current_page < meta.last_page };
      },
    },
    { orvya: true, odsign: ods.on },
  );
  return (
    <>
      <PageHeader title="Atividades" />
      <OdsMissing />
      <Toolbar>
        <Segmented
          ariaLabel="Período"
          value={period}
          onChange={(value) => f.set({ period: value === '7d' ? null : value })}
          options={PERIODS.map(({ value, label }) => ({ value, label }))}
        />
        <span className="ml-auto text-sm text-muted-foreground max-sm:hidden">
          Filtros e detalhes: <Link to={activityPath()}>Orvya</Link>
          {ods.on && (
            <>
              {' '}
              · <Link to={odsPath.activity()}>ODSign</Link>
            </>
          )}
        </span>
      </Toolbar>
      <Table
        caption="Atividades do Orvya e do ODSign"
        columns={COLUMNS}
        rows={list.rows}
        rowKey={(r) => r.key}
        getRowLabel={(r) => r.who}
        loading={list.loading && !list.rows.length}
        empty={<EmptyState compact illustration="history" title="Nenhuma atividade no período" />}
      />
      <ListTail list={list} />
    </>
  );
}
