import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Badge,
  BulkBar,
  Button,
  COLUMN_WIDTH,
  EmptyState,
  FilterButton,
  SearchBox,
  Table,
  Toolbar,
  type Column,
  type FilterGroup,
  type MenuItem,
} from '@orvya/ui';
import { AddButton } from '@/components/AddButton';
import { date, relative } from '@/lib/format';
import { ErrorCard } from '../../ui';
import { FilterSectionLayout } from '../../kit';
import { useOds, useOdsPage, type OdsPage } from '../client';
import { odsPath } from '../paths';
import { OdsBadge, OdsPagination, useOdsFilters, useOdsSelection } from '../ui';
import { useOdsAccountActions } from '../shared/actions';
import { AccountDrawer } from '../shared/drawers';
import { CustomersHeader } from '../shared/CustomersHeader';
import type { OdsAccountRow, OdsCan, OdsCustomerKpis, OdsOption } from '../shared/types';

interface Props {
  kpis: OdsCustomerKpis;
  can: OdsCan;
  accounts: OdsPage<OdsAccountRow>;
  counts: Record<string, number>;
  /** Filtros comerciais (Em teste, Aguardando plano, Inadimplentes...). */
  signalViews: Record<string, string>;
  plans: OdsOption[];
}
export const ODS_ACCOUNT_SORTS = [
  { value: 'recent', label: 'Mais recentes' },
  { value: 'name', label: 'Nome (A–Z)' },
  { value: 'users', label: 'Mais usuários' },
  { value: 'activity', label: 'Última atividade' },
];

/** Contas do ODSign, separadas por situação: filtros, busca, ações em lote e cadastro. */
export default function AccountsPage() {
  const f = useOdsFilters(['q', 'view', 'plan', 'sort'] as const, ['view']);
  const q = useOdsPage<Props>('/contas', f.query);
  const { canWrite } = useOds();
  const actions = useOdsAccountActions();
  const navigate = useNavigate();
  const p = q.data;
  const [selected, setSelected] = useOdsSelection(p?.accounts.data);
  const [editing, setEditing] = useState<OdsAccountRow | 'new' | null>(null);
  const filter = (patch: Parameters<typeof f.set>[0]) => {
    setSelected([]);
    f.set(patch);
  };
  const bulk = (action: 'suspend' | 'activate' | 'delete') =>
    void actions.bulk(action, selected.map(Number)).then((ok) => ok && setSelected([]));
  const situations: FilterGroup = {
    key: 'view',
    title: 'Situação',
    allLabel: 'Todas as situações',
    options: [
      { value: 'active', label: 'Ativas', count: p?.counts.active },
      { value: 'suspended', label: 'Suspensas ou paradas', count: p?.counts.suspended },
      ...Object.entries(p?.signalViews ?? {}).map(([value, label]) => ({
        value,
        label:
          value === 'ending'
            ? `${label} (até 3 dias)`
            : value === 'near_limit'
              ? `${label} (80% ou mais)`
              : label,
        count: p?.counts[value] ?? 0,
      })),
    ],
  };
  const columns: Column<OdsAccountRow>[] = [
    {
      key: 'name',
      header: 'Conta',
      width: COLUMN_WIDTH.primary,
      render: (a) => (
        <div className="min-w-0">
          <Link
            to={odsPath.account(a.id)}
            className="font-medium text-foreground no-underline hover:underline"
          >
            {a.name}
          </Link>
          <p className="m-0 truncate text-xs text-muted-foreground">
            {a.email ?? 'sem e-mail'}
            {a.document && ` · ${a.document}`}
          </p>
        </div>
      ),
    },
    {
      key: 'plan',
      header: 'Plano',
      width: COLUMN_WIDTH.short,
      render: (a) => (
        <div>
          {a.plan ? (
            <Badge tone="info">{a.plan}</Badge>
          ) : (
            <span className="text-muted-foreground">Sem plano</span>
          )}
          {Object.values(a.custom_limits ?? {}).some((v) => v !== null) && (
            <p className="m-0 text-xs text-muted-foreground">limites próprios</p>
          )}
        </div>
      ),
    },
    { key: 'users', header: 'Usuários', align: 'right', hideBelow: 'xl', render: (a) => a.users_count },
    {
      key: 'envelopes',
      header: 'Envelopes no mês',
      align: 'right',
      hideBelow: 'xl',
      render: (a) => a.envelopes_month.toLocaleString('pt-BR'),
    },
    {
      key: 'situation',
      header: 'Situação',
      width: COLUMN_WIDTH.status,
      render: (a) => (
        <div>
          <OdsBadge tone={a.situation.tone}>{a.situation.label}</OdsBadge>
          {a.situation.reason && (
            <p className="m-0 mt-0.5 text-xs text-muted-foreground">{a.situation.reason}</p>
          )}
        </div>
      ),
    },
    {
      key: 'activity',
      header: 'Última atividade',
      width: COLUMN_WIDTH.dateTime,
      hideBelow: 'lg',
      render: (a) => (
        <span className="whitespace-nowrap text-muted-foreground">
          {a.last_activity_at ? relative(a.last_activity_at) : 'Nunca'}
        </span>
      ),
    },
    {
      key: 'createdAt',
      header: 'Desde',
      width: COLUMN_WIDTH.date,
      hideBelow: 'xl',
      render: (a) => <span className="whitespace-nowrap">{date(a.created_at)}</span>,
    },
  ];
  const menu = (a: OdsAccountRow): MenuItem[] => [
    { label: 'Abrir conta', onClick: () => navigate(odsPath.account(a.id)) },
    { label: 'Editar', hidden: !canWrite, onClick: () => setEditing(a) },
    {
      label: 'Ver usuários',
      hidden: !p?.can.users,
      onClick: () => navigate(odsPath.users({ account: a.id })),
    },
    { separator: true, hidden: !canWrite },
    {
      label: a.status === 'active' ? 'Suspender' : 'Reativar',
      hidden: !canWrite,
      onClick: () => void (a.status === 'active' ? actions.suspend(a) : actions.reactivate(a)),
    },
    { label: 'Excluir', danger: true, hidden: !canWrite, onClick: () => void actions.remove(a) },
  ];
  return (
    <>
      <CustomersHeader
        page="accounts"
        kpis={p?.kpis}
        can={p?.can}
        actions={canWrite && <AddButton label="Adicionar conta" onClick={() => setEditing('new')} />}
      />
      <FilterSectionLayout group={situations} value={f.values.view} onChange={(view) => filter({ view })}>
        <Toolbar>
          <FilterButton
            title="Filtros das contas"
            value={f.values}
            onApply={filter}
            onClear={() => {
              setSelected([]);
              f.clear();
            }}
            groups={[
              {
                key: 'plan',
                title: 'Plano',
                allLabel: 'Todos os planos',
                options: (p?.plans ?? []).map((x) => ({ value: String(x.id), label: x.name })),
              },
              { key: 'sort', title: 'Ordenar', allLabel: 'Padrão', options: ODS_ACCOUNT_SORTS },
            ]}
          />
          <SearchBox
            inputLabel="Conta, CPF ou CNPJ, e-mail ou celular"
            placeholder="Conta, CPF ou CNPJ, e-mail ou celular"
            value={f.values.q}
            minLength={2}
            onCommit={(value) => filter({ q: value })}
          />
        </Toolbar>
        <BulkBar count={selected.length} onClear={() => setSelected([])}>
          <Button size="sm" variant="outline" onClick={() => bulk('suspend')}>
            Suspender
          </Button>
          <Button size="sm" variant="outline" onClick={() => bulk('activate')}>
            Reativar
          </Button>
          <Button size="sm" variant="destructive" onClick={() => bulk('delete')}>
            Excluir
          </Button>
        </BulkBar>
        <Table
          caption="Contas do ODSign"
          columns={columns}
          rows={p?.accounts.data ?? []}
          rowKey={(a) => String(a.id)}
          loading={!p && !q.isError}
          refreshing={q.isPlaceholderData}
          error={q.isError && !p ? <ErrorCard error={q.error} onRetry={q.refetch} /> : undefined}
          selectable={canWrite}
          selected={selected}
          onSelectedChange={setSelected}
          getRowLabel={(a) => a.name}
          rowMenu={menu}
          rowMenuLabel={(a) => `Ações para ${a.name}`}
          empty={
            f.active ? (
              <EmptyState compact filtered title="Nenhuma conta encontrada" />
            ) : f.values.view ? (
              <EmptyState compact illustration="empty" title="Nenhuma conta nesta situação" />
            ) : (
              <EmptyState
                compact
                illustration="empty"
                title="Nenhuma conta cadastrada"
                action={canWrite && <AddButton label="Adicionar conta" onClick={() => setEditing('new')} />}
              />
            )
          }
        />
        <OdsPagination meta={p?.accounts.meta} onPage={(page) => filter({ page })} />
      </FilterSectionLayout>
      {editing && (
        <AccountDrawer
          account={editing === 'new' ? null : editing}
          plans={p?.plans ?? []}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}
