import { Link, useNavigate } from 'react-router-dom';
import { Badge, Button, COLUMN_WIDTH, EmptyState, SearchBox, Table, Toolbar, type Column } from '@orvya/ui';
import { AddButton } from '@/components/AddButton';
import { date, money } from '@/lib/format';
import { FilterSectionLayout } from '../../kit';
import { useOds, type OdsPage } from '../client';
import { odsPath } from '../paths';
import { OdsBadge, OdsPagination } from '../ui';
import { odsBillingTone } from '../shared/actions';
import { unless, type BillingFilters } from './filters';

export interface SubscriptionRow {
  id: number;
  account: string | null;
  account_id: number;
  plan: string | null;
  plan_id: number | null;
  status: string;
  status_label: string;
  value: number;
  discount: number;
  /** O valor com o desconto, por ciclo. */
  effective: number;
  courtesy: boolean;
  billing_type: string | null;
  next_due_date: string | null;
  asaas: boolean;
  unconfirmed: boolean;
  trial_ends_at: string | null;
  canceled_at: string | null;
  ends_at: string | null;
}

/** Próximo marco da assinatura: fim do teste, fim do plano cancelado ou o vencimento. */
const nextMark = (s: SubscriptionRow) =>
  s.status === 'trial'
    ? `teste até ${date(s.trial_ends_at)}`
    : s.canceled_at
      ? `plano até ${date(s.ends_at)}`
      : s.next_due_date
        ? date(s.next_due_date)
        : '—';

export function SubscriptionsTab({
  subscriptions,
  filters: f,
  refreshing,
  onEdit,
}: {
  subscriptions: OdsPage<SubscriptionRow> & { counts: Record<string, number> };
  filters: BillingFilters;
  refreshing: boolean;
  onEdit: (subscription: SubscriptionRow | 'new') => void;
}) {
  const { has, canWrite } = useOds();
  const navigate = useNavigate();
  const { counts } = subscriptions;
  const view = unless(f.values.sub_view, 'all');
  // A situação fica nas fichas, não nos filtros: "Limpar filtros" a mantém.
  const clear = () => f.set({ sub_q: null, sub_page: null });
  const columns: Column<SubscriptionRow>[] = [
    {
      key: 'account',
      header: 'Conta',
      width: COLUMN_WIDTH.secondary,
      render: (s) =>
        has('accounts') ? (
          <Link
            to={odsPath.account(s.account_id)}
            className="font-medium text-foreground no-underline hover:underline"
          >
            {s.account ?? 'Conta excluída'}
          </Link>
        ) : (
          <span className="font-medium">{s.account ?? 'Conta excluída'}</span>
        ),
    },
    {
      key: 'plan',
      header: 'Plano',
      render: (s) => (
        <div>
          <Badge tone="info">{s.plan ?? 'Sem plano'}</Badge>
          {s.asaas ? (
            <p className="m-0 mt-0.5 text-xs text-muted-foreground">no meio de pagamento</p>
          ) : (
            s.unconfirmed && (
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
      header: 'Valor por ciclo',
      width: COLUMN_WIDTH.money,
      align: 'right',
      render: (s) => (
        <div>
          <span className="font-medium">{s.courtesy ? 'cortesia' : money(s.effective)}</span>
          {!!s.discount && !s.courtesy && (
            <p className="m-0 text-xs text-muted-foreground">
              <s>{money(s.value)}</s> · −{money(s.discount)}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Situação',
      width: COLUMN_WIDTH.status,
      render: (s) =>
        s.canceled_at ? (
          <OdsBadge tone="warning">Cancelada pelo cliente</OdsBadge>
        ) : (
          <OdsBadge tone={odsBillingTone(s.status)}>{s.status_label}</OdsBadge>
        ),
    },
    { key: 'next', header: 'Próximo vencimento', width: COLUMN_WIDTH.person, render: nextMark },
  ];
  return (
    <>
      <FilterSectionLayout
        group={{
          key: 'sub_view',
          title: 'Situação',
          allLabel: 'Todas as situações',
          options: [
            { value: 'trial', label: 'Teste grátis', count: counts.trial ?? 0 },
            { value: 'courtesy', label: 'Cortesia', count: counts.courtesy ?? 0 },
            { value: 'canceled', label: 'Cancelada pelo cliente', count: counts.canceled ?? 0 },
          ],
        }}
        value={view}
        onChange={(next) => f.set({ sub_view: next, sub_page: null })}
      >
        <Toolbar>
          <SearchBox
            inputLabel="Conta, e-mail, CPF ou CNPJ"
            placeholder="Conta, e-mail, CPF ou CNPJ"
            value={f.values.sub_q}
            onCommit={(value) => f.set({ sub_q: value, sub_page: null })}
          />
        </Toolbar>
        <Table
          caption="Assinaturas"
          columns={columns}
          rows={subscriptions.data}
          rowKey={(s) => String(s.id)}
          refreshing={refreshing}
          getRowLabel={(s) => `assinatura de ${s.account ?? 'conta excluída'}`}
          rowMenu={(s) => [
            { label: 'Alterar', hidden: !canWrite, onClick: () => onEdit(s) },
            {
              label: 'Ver conta',
              hidden: !has('accounts'),
              onClick: () => navigate(odsPath.account(s.account_id)),
            },
          ]}
          rowMenuLabel={(s) => `Ações da assinatura de ${s.account ?? 'conta excluída'}`}
          empty={
            f.values.sub_q ? (
              <EmptyState
                compact
                filtered
                title="Nenhuma assinatura encontrada"
                action={
                  <Button variant="outline" onClick={clear}>
                    Limpar filtros
                  </Button>
                }
              />
            ) : view ? (
              <EmptyState compact illustration="empty" title="Nenhuma assinatura nesta situação" />
            ) : (
              <EmptyState
                compact
                illustration="empty"
                title="Nenhuma assinatura ainda"
                description="Assine uma conta em um plano para gerar cobranças recorrentes."
                action={canWrite && <AddButton label="Adicionar assinatura" onClick={() => onEdit('new')} />}
              />
            )
          }
        />
        <OdsPagination meta={subscriptions.meta} onPage={(page) => f.set({ sub_page: page })} />
      </FilterSectionLayout>
    </>
  );
}
