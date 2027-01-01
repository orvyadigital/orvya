import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Avatar,
  Autocomplete,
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
} from '@orvya/ui';
import { AddButton } from '@/components/AddButton';
import { relative } from '@/lib/format';
import { ErrorCard } from '../../ui';
import { FilterSectionLayout } from '../../kit';
import { useOds, useOdsPage, type OdsPage } from '../client';
import { odsPath } from '../paths';
import { loadOdsAccounts, OdsBadge, OdsPagination, useOdsFilters } from '../ui';
import { odsUserStatus, useOdsUserActions, type OdsUserBulk } from '../shared/actions';
import { ImpersonateModal, MoveUsersModal, UserDrawer } from '../shared/drawers';
import { CustomersHeader } from '../shared/CustomersHeader';
import type { OdsCan, OdsCustomerKpis, OdsImpersonateTarget, OdsUserRow } from '../shared/types';

interface Props {
  kpis: OdsCustomerKpis;
  can: OdsCan;
  users: OdsPage<OdsUserRow>;
  roles: Record<string, string>;
  counts: Record<string, number>;
  filters: { account: string | null; account_name: string | null };
}

/** Usuários das contas do ODSign, separados por situação: filtros, busca, ações em lote e cadastro. A equipe fica em Equipe. */
export default function UsersPage() {
  const f = useOdsFilters(['q', 'view', 'account', 'role', 'sort'] as const, ['view']);
  const q = useOdsPage<Props>('/usuarios', f.query);
  const { canWrite } = useOds();
  const actions = useOdsUserActions();
  const [selected, setSelected] = useState<string[]>([]);
  const [editing, setEditing] = useState<OdsUserRow | 'new' | null>(null);
  const [impersonating, setImpersonating] = useState<OdsImpersonateTarget | null>(null);
  const [moving, setMoving] = useState(false);
  const p = q.data;
  const account =
    f.values.account && p?.filters.account_name
      ? { id: Number(f.values.account), name: p.filters.account_name }
      : null;
  const filter = (patch: Parameters<typeof f.set>[0]) => {
    setSelected([]);
    f.set(patch);
  };
  const bulk = async (action: OdsUserBulk, extra?: Record<string, unknown>) => {
    if (await actions.bulk(action, selected.map(Number), extra)) {
      setSelected([]);
      setMoving(false);
    }
  };
  const situations: FilterGroup = {
    key: 'view',
    title: 'Situação',
    allLabel: 'Todas as situações',
    options: [
      { value: 'active', label: 'Ativos', count: p?.counts.active },
      { value: 'blocked', label: 'Bloqueados', count: p?.counts.blocked },
      { value: 'never', label: 'Nunca acessaram', count: p?.counts.never },
    ],
  };
  const columns: Column<OdsUserRow>[] = [
    {
      key: 'name',
      header: 'Usuário',
      width: COLUMN_WIDTH.primary,
      render: (u) => (
        <div className="flex items-center gap-3">
          <Avatar name={u.name} src={u.avatar_url ?? undefined} decorative />
          <div className="min-w-0">
            <Link
              to={odsPath.user(u.id)}
              className="font-medium text-foreground no-underline hover:underline"
            >
              {u.name}
            </Link>
            <p className="m-0 truncate text-xs text-muted-foreground">{u.email}</p>
          </div>
        </div>
      ),
    },
    {
      key: 'account',
      header: 'Conta',
      width: COLUMN_WIDTH.person,
      render: (u) =>
        u.account && u.account_id && p?.can.accounts ? (
          <Link to={odsPath.account(u.account_id)}>{u.account}</Link>
        ) : (
          (u.account ?? '—')
        ),
    },
    {
      key: 'role',
      header: 'Papel',
      width: COLUMN_WIDTH.short,
      hideBelow: 'xl',
      render: (u) => <span className="whitespace-nowrap">{p?.roles[u.role] ?? u.role}</span>,
    },
    {
      key: 'status',
      header: 'Situação',
      width: COLUMN_WIDTH.status,
      render: (u) => <OdsBadge tone={odsUserStatus(u).tone}>{odsUserStatus(u).label}</OdsBadge>,
    },
    {
      key: 'login',
      header: 'Último acesso',
      width: COLUMN_WIDTH.dateTime,
      hideBelow: 'lg',
      render: (u) => (
        <span className="whitespace-nowrap text-muted-foreground">
          {u.last_login_at ? relative(u.last_login_at) : 'Nunca'}
        </span>
      ),
    },
  ];
  return (
    <>
      <CustomersHeader
        page="users"
        kpis={p?.kpis}
        can={p?.can}
        actions={canWrite && <AddButton label="Adicionar usuário" onClick={() => setEditing('new')} />}
      />
      <FilterSectionLayout group={situations} value={f.values.view} onChange={(view) => filter({ view })}>
        <Toolbar>
          <FilterButton
            title="Filtros dos usuários"
            value={f.values}
            onApply={filter}
            onClear={() => {
              setSelected([]);
              f.clear();
            }}
            groups={[
              {
                key: 'role',
                title: 'Papel',
                allLabel: 'Todos os papéis',
                options: Object.entries(p?.roles ?? {}).map(([value, label]) => ({ value, label })),
              },
              {
                key: 'sort',
                title: 'Ordenar',
                allLabel: 'Padrão',
                options: [
                  { value: 'recent', label: 'Mais recentes' },
                  { value: 'name', label: 'Nome (A–Z)' },
                  { value: 'login', label: 'Último acesso' },
                ],
              },
            ]}
            fields={[
              {
                key: 'account',
                title: 'Conta',
                value: f.values.account ? (account?.name ?? 'selecionada') : '',
                onClear: () => filter({ account: null }),
                children: (
                  <Autocomplete
                    aria-label="Conta"
                    value={account ? { id: String(account.id), label: account.name } : null}
                    onChange={(v) => filter({ account: v?.id ?? null })}
                    load={loadOdsAccounts}
                    placeholder="Nome, e-mail ou CNPJ da conta"
                  />
                ),
              },
            ]}
          />
          <SearchBox
            inputLabel="Nome, e-mail ou celular"
            placeholder="Nome, e-mail ou celular"
            value={f.values.q}
            minLength={2}
            onCommit={(value) => filter({ q: value })}
          />
        </Toolbar>
        <BulkBar count={selected.length} onClear={() => setSelected([])}>
          <Button size="sm" variant="outline" onClick={() => void bulk('block')}>
            Bloquear
          </Button>
          <Button size="sm" variant="outline" onClick={() => void bulk('unblock')}>
            Desbloquear
          </Button>
          <Button size="sm" variant="outline" onClick={() => setMoving(true)}>
            Mover de conta
          </Button>
          <Button size="sm" variant="outline" onClick={() => void bulk('logout')}>
            Encerrar sessões
          </Button>
          <Button size="sm" variant="destructive" onClick={() => void bulk('delete')}>
            Excluir
          </Button>
        </BulkBar>
        <Table
          caption="Usuários do ODSign"
          columns={columns}
          rows={p?.users.data ?? []}
          rowKey={(u) => String(u.id)}
          loading={!p && !q.isError}
          refreshing={q.isPlaceholderData}
          error={q.isError && !p ? <ErrorCard error={q.error} onRetry={q.refetch} /> : undefined}
          selectable={canWrite}
          selected={selected}
          onSelectedChange={setSelected}
          getRowLabel={(u) => u.name}
          rowMenu={
            canWrite
              ? (u) =>
                  actions.menu(u, { detail: true, edit: () => setEditing(u), impersonate: setImpersonating })
              : undefined
          }
          rowMenuLabel={(u) => `Ações para ${u.name}`}
          empty={
            f.active ? (
              <EmptyState compact filtered title="Nenhum usuário encontrado" />
            ) : (
              <EmptyState
                compact
                illustration="team"
                title={f.values.view ? 'Nenhum usuário nesta situação' : 'Nenhum usuário cadastrado'}
              />
            )
          }
        />
        <OdsPagination meta={p?.users.meta} onPage={(page) => filter({ page })} />
      </FilterSectionLayout>
      {editing && (
        <UserDrawer
          user={editing === 'new' ? null : editing}
          roles={p?.roles ?? {}}
          account={account}
          onClose={() => setEditing(null)}
        />
      )}
      {impersonating && <ImpersonateModal target={impersonating} onClose={() => setImpersonating(null)} />}
      {moving && (
        <MoveUsersModal
          count={selected.length}
          loading={actions.pending}
          onMove={(account_id) => void bulk('move', { account_id })}
          onClose={() => setMoving(false)}
        />
      )}
    </>
  );
}
