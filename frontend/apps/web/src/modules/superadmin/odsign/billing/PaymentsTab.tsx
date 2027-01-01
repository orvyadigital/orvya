import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Autocomplete,
  Badge,
  Button,
  COLUMN_WIDTH,
  DescriptionList,
  EmptyState,
  FilterButton,
  Modal,
  RowMenu,
  SearchBox,
  Table,
  Toolbar,
  type Column,
  type FilterField,
  type FilterGroup,
  type MenuItem,
} from '@orvya/ui';
import { AddButton } from '@/components/AddButton';
import { date, money, plural, todayIso } from '@/lib/format';
import { useSaPerms } from '../../ui';
import { FilterSectionLayout } from '../../kit';
import { useOds, type OdsPage } from '../client';
import { odsPath } from '../paths';
import { loadOdsAccounts, OdsBadge, OdsKpis, OdsPagination } from '../ui';
import { odsBillingTone, odsBillingType, odsPaymentStatus, useOdsPaymentActions } from '../shared/actions';
import type { OdsPayment } from '../shared/types';
import { unless, type BillingFilters } from './filters';

const isLate = (p: OdsPayment) =>
  p.status === 'overdue' || (!!p.due_date && p.status === 'pending' && p.due_date < todayIso());

const late = (due: string | null) => {
  const days = due ? Math.round((Date.parse(todayIso()) - Date.parse(due.slice(0, 10))) / 86_400_000) : 0;
  return days < 1 ? 'vencida' : days === 1 ? 'há 1 dia' : `há ${days} dias`;
};

/** As cobranças de todas as contas, separadas por situação, com os totais, o detalhe e as ações de cada uma. */
export function PaymentsTab({
  payments,
  counts,
  stats,
  periods,
  account,
  filters: f,
  refreshing,
  onCharge,
}: {
  payments: OdsPage<OdsPayment>;
  counts: Record<string, number>;
  /** Totais de todas as contas; não mudam com os filtros. */
  stats: {
    received_month: number;
    received_month_count: number;
    pending_value: number;
    overdue_value: number;
    overdue_count: number;
  };
  periods: Record<string, string>;
  /** A conta do filtro, com o nome que o ODSign devolve. */
  account: { id: number | null; name: string | null };
  filters: BillingFilters;
  refreshing: boolean;
  onCharge: () => void;
}) {
  const { has, canWrite } = useOds();
  const { canClients } = useSaPerms();
  const actions = useOdsPaymentActions();
  const navigate = useNavigate();
  const [detail, setDetail] = useState<number | null>(null);
  const open = payments.data.find((p) => p.id === detail);
  const v = f.values;
  const status = unless(v.status, 'all');
  const period = unless(v.period, 'all');
  // A situação fica nas fichas, não nos filtros: "Limpar filtros" a mantém.
  const filtered = !!(period || v.account || v.q);
  const clear = () => f.set({ period: null, account: null, q: null });
  const situations: FilterGroup = {
    key: 'status',
    title: 'Situação',
    allLabel: 'Todas as situações',
    options: [
      { value: 'pending', label: 'Em aberto', count: counts.pending ?? 0 },
      { value: 'overdue', label: 'Vencidas', count: counts.overdue ?? 0 },
      { value: 'received', label: 'Pagas', count: counts.received ?? 0 },
      { value: 'canceled', label: 'Canceladas', count: counts.canceled ?? 0 },
      { value: 'refunded', label: 'Estornadas', count: counts.refunded ?? 0 },
    ],
  };
  const picked = v.account
    ? {
        id: v.account,
        label: String(account.id) === v.account ? (account.name ?? 'Conta') : 'Conta escolhida',
      }
    : null;
  const canPick = has('accounts') && canClients;
  const fields: FilterField[] = [
    {
      key: 'account',
      title: 'Conta',
      value: picked?.label,
      onClear: () => f.set({ account: null }),
      children: canPick ? (
        <Autocomplete
          aria-label="Conta"
          placeholder="Nome, e-mail ou CNPJ da conta"
          minChars={2}
          value={picked}
          onChange={(o) => f.set({ account: o?.id ?? null })}
          load={loadOdsAccounts}
        />
      ) : undefined,
    },
  ];
  const menu = (p: OdsPayment): MenuItem[] =>
    canWrite
      ? actions.menu(p, { account: has('accounts') })
      : [
          {
            label: 'Abrir link de pagamento',
            hidden: !p.invoice_url || p.debiting,
            onClick: () => window.open(p.invoice_url!, '_blank', 'noopener'),
          },
          {
            label: 'Ver conta',
            hidden: !has('accounts'),
            onClick: () => navigate(odsPath.account(p.account_id, 'billing')),
          },
        ];
  const columns: Column<OdsPayment>[] = [
    {
      key: 'due',
      header: 'Vencimento',
      width: COLUMN_WIDTH.date,
      render: (p) => (
        <div>
          {date(p.due_date)}
          {isLate(p) && <p className="m-0 text-xs text-destructive">{late(p.due_date)}</p>}
        </div>
      ),
    },
    {
      key: 'account',
      header: 'Conta',
      width: COLUMN_WIDTH.secondary,
      render: (p) =>
        has('accounts') ? (
          <Link
            to={odsPath.account(p.account_id)}
            className="font-medium text-foreground no-underline hover:underline"
          >
            {p.account ?? 'Conta excluída'}
          </Link>
        ) : (
          <span className="font-medium">{p.account ?? 'Conta excluída'}</span>
        ),
    },
    {
      key: 'description',
      header: 'Descrição',
      render: (p) => (
        <div>
          {p.description ?? '—'}
          {p.asaas ? (
            <p className="m-0 text-xs text-muted-foreground">no meio de pagamento</p>
          ) : (
            p.unconfirmed && (
              <p className="m-0 mt-0.5">
                <Badge tone="warning">Sem resposta do meio de pagamento</Badge>
              </p>
            )
          )}
        </div>
      ),
    },
    {
      key: 'value',
      header: 'Valor',
      align: 'right',
      width: COLUMN_WIDTH.money,
      render: (p) => (
        <Button
          variant="link"
          size="inline"
          aria-label={`Ver detalhes da cobrança de ${money(p.value)}`}
          onClick={() => setDetail(p.id)}
        >
          {money(p.value)}
        </Button>
      ),
    },
    {
      key: 'status',
      header: 'Situação',
      width: COLUMN_WIDTH.status,
      render: (p) => <OdsBadge tone={odsBillingTone(p.status)}>{odsPaymentStatus(p)}</OdsBadge>,
    },
    {
      key: 'type',
      header: 'Forma',
      width: COLUMN_WIDTH.short,
      hideBelow: 'xl',
      render: (p) => odsBillingType(p.billing_type),
    },
  ];
  return (
    <>
      <FilterSectionLayout group={situations} value={status} onChange={(next) => f.set({ status: next })}>
        <Toolbar>
          <FilterButton
            title="Filtros das faturas"
            value={{ period }}
            onApply={f.set}
            onClear={clear}
            groups={[
              {
                key: 'period',
                title: 'Período',
                allLabel: periods.all ?? 'Todo o período',
                options: Object.entries(periods)
                  .filter(([value]) => value !== 'all')
                  .map(([value, label]) => ({ value, label })),
              },
            ]}
            fields={fields}
          />
          <SearchBox
            inputLabel="Código da cobrança, descrição ou conta"
            placeholder="Código, descrição ou conta"
            value={v.q}
            onCommit={(value) => f.set({ q: value })}
          />
        </Toolbar>
        <OdsKpis
          label="Totais das cobranças"
          items={[
            {
              label: 'Recebido no mês',
              value: money(stats.received_month),
              hint: plural(stats.received_month_count, 'pagamento', 'pagamentos'),
            },
            {
              label: 'Em aberto',
              value: money(stats.pending_value),
              hint: plural(counts.pending ?? 0, 'cobrança', 'cobranças'),
            },
            {
              label: 'Vencido',
              value: money(stats.overdue_value),
              hint: plural(stats.overdue_count, 'cobrança', 'cobranças'),
              tone: stats.overdue_count ? 'danger' : undefined,
            },
          ]}
        />
        <Table
          caption="Faturas"
          columns={columns}
          rows={payments.data}
          rowKey={(p) => String(p.id)}
          refreshing={refreshing}
          getRowLabel={(p) => `cobrança de ${p.account ?? 'conta excluída'}`}
          rowMenu={menu}
          rowMenuLabel={(p) => `Ações da cobrança de ${p.account ?? 'conta excluída'}`}
          empty={
            filtered ? (
              <EmptyState
                compact
                filtered
                title="Nenhuma cobrança encontrada"
                action={
                  <Button variant="outline" onClick={clear}>
                    Limpar filtros
                  </Button>
                }
              />
            ) : status ? (
              <EmptyState compact illustration="invoice" title="Nenhuma cobrança nesta situação" />
            ) : (
              <EmptyState
                compact
                illustration="invoice"
                title="Nenhuma cobrança emitida ainda"
                description="Assine uma conta em um plano para gerar as cobranças recorrentes ou crie uma cobrança avulsa."
                action={canWrite && <AddButton label="Cobrança avulsa" onClick={onCharge} />}
              />
            )
          }
        />
        <OdsPagination meta={payments.meta} onPage={(page) => f.set({ page })} />
      </FilterSectionLayout>
      {open && (
        <Modal
          open
          size="medium"
          onClose={() => setDetail(null)}
          title="Detalhes da cobrança"
          headerActions={<RowMenu items={menu(open)} label="Mais ações da cobrança" />}
        >
          <DescriptionList
            items={[
              ['Cobrança', `#${open.id}`],
              ['Vencimento', date(open.due_date)],
              ['Valor', <strong key="value">{money(open.value)}</strong>],
              ['Conta', open.account],
              ['Forma de pagamento', odsBillingType(open.billing_type)],
              [
                'Situação',
                <OdsBadge key="status" tone={odsBillingTone(open.status)}>
                  {odsPaymentStatus(open)}
                </OdsBadge>,
              ],
              ...(open.description ? [['Descrição', open.description] as [string, string]] : []),
            ]}
          />
        </Modal>
      )}
    </>
  );
}
