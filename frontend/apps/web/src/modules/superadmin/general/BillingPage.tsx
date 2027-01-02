import { Link } from 'react-router-dom';
import {
  COLUMN_WIDTH,
  EmptyState,
  FilterButton,
  PageHeader,
  SearchBox,
  Table,
  Toolbar,
  type Column,
} from '@orvya/ui';
import { INVOICE_STATUS_LABEL } from '@orvya/shared';
import { api } from '@/lib/api';
import { date, money } from '@/lib/format';
import { useSaPerms, type AdminPage } from '../ui';
import { OPEN_STATUSES, PAID_STATUSES, type Invoice } from '../billing/shared';
import { invoicePath } from '../paths';
import { odsData, type OdsPage } from '../odsign/client';
import { odsPath } from '../odsign/paths';
import { OdsBadge, useOdsFilters, type OdsTone } from '../odsign/ui';
import { odsBillingTone, odsPaymentStatus } from '../odsign/shared/actions';
import type { OdsPayment } from '../odsign/shared/types';
import { AppBadge, ListTail, OdsMissing, useBothApps, useOdsAvailable, type App } from './shared';

interface Row {
  key: string;
  app: App;
  sortAt: string | null;
  account: string;
  description: string;
  value: string | number;
  /** Nulo quando a página é de uma área que a pessoa não tem. */
  to: string | null;
  status: { label: string; tone: OdsTone };
}
/** Cada situação do filtro, com o nome dela em cada app. */
const STATUS: Record<string, { label: string; orvya: string; odsign: string }> = {
  overdue: { label: 'Vencidas', orvya: 'OVERDUE', odsign: 'overdue' },
  pending: { label: 'Em aberto', orvya: 'PENDING', odsign: 'pending' },
  paid: { label: 'Pagas', orvya: PAID_STATUSES.join(','), odsign: 'received' },
};
/** Confirmada, recebida ou recebida em dinheiro: aqui, com o ODSign ao lado, é tudo paga. */
const orvyaLabel = (status: string) =>
  PAID_STATUSES.includes(status)
    ? 'Paga'
    : ((INVOICE_STATUS_LABEL as Record<string, string>)[status] ?? status);
const orvyaTone = (status: string): OdsTone =>
  status === 'OVERDUE'
    ? 'danger'
    : PAID_STATUSES.includes(status)
      ? 'success'
      : OPEN_STATUSES.includes(status)
        ? 'warning'
        : 'neutral';

const COLUMNS: Column<Row>[] = [
  { key: 'app', header: 'App', width: COLUMN_WIDTH.short, render: (r) => <AppBadge app={r.app} /> },
  {
    key: 'account',
    header: 'Conta',
    width: COLUMN_WIDTH.primary,
    render: (r) => (
      <div className="min-w-0">
        {r.to ? (
          <Link to={r.to} className="font-medium text-foreground no-underline hover:underline">
            {r.account}
          </Link>
        ) : (
          <span className="font-medium">{r.account}</span>
        )}
        <p className="m-0 truncate text-xs text-muted-foreground">{r.description}</p>
      </div>
    ),
  },
  { key: 'due', header: 'Vencimento', width: COLUMN_WIDTH.date, render: (r) => date(r.sortAt) },
  { key: 'value', header: 'Valor', align: 'right', render: (r) => money(r.value) },
  {
    key: 'status',
    header: 'Situação',
    width: COLUMN_WIDTH.status,
    render: (r) => <OdsBadge tone={r.status.tone}>{r.status.label}</OdsBadge>,
  },
];

/** Cobranças do Orvya e do ODSign numa lista só, pelo vencimento. Cada uma abre no lugar onde se dá baixa ou cancela. */
export default function BillingPage() {
  const f = useOdsFilters(['q', 'status'] as const);
  const ods = useOdsAvailable('billing');
  const { canClients } = useSaPerms();
  const status = STATUS[f.values.status];
  const list = useBothApps<Row>(
    ['billing', f.values.q, f.values.status],
    {
      orvya: async (page, signal) => {
        const r = await api.get<AdminPage<Invoice>>(
          '/superadmin/invoices',
          { page, pageSize: 25, sort: 'dueDate:desc', q: f.values.q, status: status?.orvya },
          { signal },
        );
        return {
          rows: r.data.map((i) => ({
            key: `orvya:${i.id}`,
            app: 'orvya' as const,
            sortAt: i.dueDate,
            account: i.tenant?.name ?? '—',
            description: i.description ?? '—',
            value: i.value,
            to: invoicePath(i.id),
            status: { label: orvyaLabel(i.status), tone: orvyaTone(i.status) },
          })),
          hasMore: r.page * r.pageSize < r.total,
        };
      },
      odsign: async (page, signal) => {
        const { props } = await api.get<{ props: { payments: OdsPage<OdsPayment> } }>(
          odsData('/cobrancas'),
          { page, q: f.values.q, status: status?.odsign },
          { signal },
        );
        const { data, meta } = props.payments;
        return {
          rows: data.map((p) => ({
            key: `odsign:${p.id}`,
            app: 'odsign' as const,
            sortAt: p.due_date,
            account: p.account ?? '—',
            description: p.description ?? '—',
            value: p.value,
            to: canClients ? odsPath.account(p.account_id, 'billing') : null,
            status: { label: odsPaymentStatus(p), tone: odsBillingTone(p.status) },
          })),
          hasMore: meta.current_page < meta.last_page,
        };
      },
    },
    { orvya: true, odsign: ods.on },
  );
  return (
    <>
      <PageHeader title="Cobranças" />
      <OdsMissing module="billing" />
      <Toolbar>
        <FilterButton
          title="Filtros das cobranças"
          value={f.values}
          onApply={f.set}
          onClear={f.clear}
          groups={[
            {
              key: 'status',
              title: 'Situação',
              allLabel: 'Todas as situações',
              options: Object.entries(STATUS).map(([value, s]) => ({ value, label: s.label })),
            },
          ]}
        />
        <SearchBox
          inputLabel="Conta ou descrição"
          placeholder="Conta ou descrição"
          value={f.values.q}
          minLength={2}
          onCommit={(q) => f.set({ q })}
        />
      </Toolbar>
      <Table
        caption="Cobranças do Orvya e do ODSign"
        columns={COLUMNS}
        rows={list.rows}
        rowKey={(r) => r.key}
        getRowLabel={(r) => r.account}
        loading={list.loading && !list.rows.length}
        empty={<EmptyState compact filtered={f.active} title="Nenhuma cobrança encontrada" />}
      />
      <ListTail list={list} />
    </>
  );
}
