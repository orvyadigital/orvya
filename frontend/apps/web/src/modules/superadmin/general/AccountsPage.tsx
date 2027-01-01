import { Link } from 'react-router-dom';
import {
  Badge,
  COLUMN_WIDTH,
  EmptyState,
  PageHeader,
  SearchBox,
  Table,
  Toolbar,
  type Column,
} from '@orvya/ui';
import { SUBSCRIPTION_STATUS_LABEL } from '@orvya/shared';
import { api } from '@/lib/api';
import { date } from '@/lib/format';
import type { AdminPage } from '../ui';
import { officePath } from '../paths';
import { odsData, type OdsPage } from '../odsign/client';
import { odsPath } from '../odsign/paths';
import { OdsBadge, useOdsFilters, type OdsTone } from '../odsign/ui';
import type { OdsAccountRow } from '../odsign/shared/types';
import type { OfficeRow } from '../pages/accounts/OfficesTab';
import { AppBadge, ListTail, OdsMissing, useBothApps, useOdsAvailable, type App } from './shared';

interface Row {
  key: string;
  app: App;
  sortAt: string | null;
  name: string;
  detail: string;
  to: string;
  plan: string | null;
  users: number;
  status: { label: string; tone: OdsTone };
}
const TONE: Record<string, OdsTone> = {
  ACTIVE: 'success',
  TRIAL: 'info',
  PAST_DUE: 'danger',
  SUSPENDED: 'danger',
  CANCELED: 'neutral',
};
const fromOrvya = (t: OfficeRow): Row => ({
  key: `orvya:${t.id}`,
  app: 'orvya',
  sortAt: t.createdAt,
  name: t.name,
  detail: [t.owner?.email, t.document].filter(Boolean).join(' · ') || 'sem e-mail',
  to: officePath(t.id),
  plan: t.plan?.name ?? null,
  users: t.usage.users,
  status: {
    label: SUBSCRIPTION_STATUS_LABEL[t.status] ?? t.status,
    tone: TONE[t.status] ?? 'neutral',
  },
});
const fromOds = (a: OdsAccountRow): Row => ({
  key: `odsign:${a.id}`,
  app: 'odsign',
  sortAt: a.created_at,
  name: a.name,
  detail: [a.email, a.document].filter(Boolean).join(' · ') || 'sem e-mail',
  to: odsPath.account(a.id),
  plan: a.plan,
  users: a.users_count,
  status: a.situation,
});

const COLUMNS: Column<Row>[] = [
  { key: 'app', header: 'App', width: COLUMN_WIDTH.short, render: (r) => <AppBadge app={r.app} /> },
  {
    key: 'name',
    header: 'Conta',
    width: COLUMN_WIDTH.primary,
    render: (r) => (
      <div className="min-w-0">
        <Link to={r.to} className="font-medium text-foreground no-underline hover:underline">
          {r.name}
        </Link>
        <p className="m-0 truncate text-xs text-muted-foreground">{r.detail}</p>
      </div>
    ),
  },
  {
    key: 'plan',
    header: 'Plano',
    render: (r) =>
      r.plan ? <Badge tone="info">{r.plan}</Badge> : <span className="text-muted-foreground">Sem plano</span>,
  },
  { key: 'users', header: 'Usuários', align: 'right', hideBelow: 'lg', render: (r) => r.users },
  { key: 'created', header: 'Cliente desde', hideBelow: 'lg', render: (r) => date(r.sortAt) },
  {
    key: 'status',
    header: 'Situação',
    width: COLUMN_WIDTH.status,
    render: (r) => <OdsBadge tone={r.status.tone}>{r.status.label}</OdsBadge>,
  },
];

/** Contas do Orvya e do ODSign numa lista só, da mais nova para a mais antiga. */
export default function AccountsPage() {
  const f = useOdsFilters(['q'] as const);
  const ods = useOdsAvailable('accounts');
  const list = useBothApps<Row>(
    ['accounts', f.values.q],
    {
      orvya: async (page, signal) => {
        const r = await api.get<AdminPage<OfficeRow>>(
          '/superadmin/tenants',
          { page, pageSize: 25, sort: 'createdAt:desc', q: f.values.q },
          { signal },
        );
        return { rows: r.data.map(fromOrvya), hasMore: r.page * r.pageSize < r.total };
      },
      odsign: async (page, signal) => {
        const { props } = await api.get<{ props: { accounts: OdsPage<OdsAccountRow> } }>(
          odsData('/contas'),
          { page, q: f.values.q, sort: 'recent' },
          { signal },
        );
        const { data, meta } = props.accounts;
        return { rows: data.map(fromOds), hasMore: meta.current_page < meta.last_page };
      },
    },
    { orvya: true, odsign: ods.on },
  );
  return (
    <>
      <PageHeader title="Contas" />
      <OdsMissing module="accounts" />
      <Toolbar>
        <SearchBox
          inputLabel="Nome, e-mail, CPF ou CNPJ"
          placeholder="Nome, e-mail ou CNPJ"
          value={f.values.q}
          minLength={2}
          onCommit={(q) => f.set({ q })}
        />
      </Toolbar>
      <Table
        caption="Contas do Orvya e do ODSign"
        columns={COLUMNS}
        rows={list.rows}
        rowKey={(r) => r.key}
        getRowLabel={(r) => r.name}
        loading={list.loading && !list.rows.length}
        empty={<EmptyState compact filtered={f.active} title="Nenhuma conta encontrada" />}
      />
      <ListTail list={list} />
    </>
  );
}
