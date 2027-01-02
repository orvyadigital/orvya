import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Autocomplete,
  Avatar,
  Badge,
  Button,
  Card,
  COLUMN_WIDTH,
  DescriptionList,
  Disclosure,
  EmptyState,
  FilterButton,
  Modal,
  PageHeader,
  SearchBox,
  Table,
  Toolbar,
  type AcOption,
  type Column,
  type FilterField,
  type FilterGroup,
} from '@orvya/ui';
import { dateTime, relative } from '@/lib/format';
import { ErrorCard, useSaPerms } from '../../ui';
import { FilterSectionLayout } from '../../kit';
import { useOds, useOdsPage, type OdsModule, type OdsPage } from '../client';
import { odsPath } from '../paths';
import { loadOdsAccounts, loadOdsPeople, OdsPagination, useOdsFilters } from '../ui';
import type { OdsActivity } from '../shared/types';

interface Log extends OdsActivity {
  email: string | null;
  target_id: string | number | null;
  /** O alvo é alguém da equipe: a página dele é a Equipe. */
  target_team: boolean;
}
interface Props {
  logs: OdsPage<Log>;
  filters: {
    actor: number | null;
    actor_name: string | null;
    account: number | null;
    account_name: string | null;
  };
  counts: Record<string, number>;
}

const TYPES = [
  { value: 'team', label: 'Só equipe' },
  { value: 'changes', label: 'Alterações' },
  { value: 'deletes', label: 'Exclusões' },
  { value: 'access', label: 'Acessos' },
  { value: 'commercial', label: 'Comercial' },
  { value: 'system', label: 'Sistema' },
  { value: 'impersonated', label: 'Acesso de atendimento' },
];
/** Sem período no endereço, o ODSign mostra os últimos 7 dias. */
const PERIODS = [
  { value: 'today', label: 'Hoje' },
  { value: '', label: 'Últimos 7 dias' },
  { value: '30d', label: 'Últimos 30 dias' },
  { value: 'all', label: 'Todo o período' },
];
/** O que foi feito, para ler sem o nome de quem fez: "Alterou usuário"; o nome do alvo fica na coluna dele. */
const actionText = (l: Log) => {
  const text = [l.action_label, l.target_label].filter(Boolean).join(' ').replace(/:$/, '');
  return text.charAt(0).toLocaleUpperCase('pt-BR') + text.slice(1);
};

/** Página do alvo no console, quando existe. */
function targetPath(l: Log, has: (module: OdsModule) => boolean): string | null {
  if (!l.target_id || l.action === 'deleted') return null;
  if (l.target_type === 'Account') return has('accounts') ? odsPath.account(l.target_id) : null;
  if (l.target_type !== 'User') return null;
  if (l.target_team) return has('team') ? odsPath.team({ user: l.target_id }) : null;
  return has('users') ? odsPath.user(l.target_id) : null;
}
const changeText = (v: unknown) =>
  v === null || v === undefined || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v);

/** Atividades do ODSign, separadas por tipo: quem fez o quê, com o alvo, o que mudou e de onde. */
export default function ActivityPage() {
  // `user` é o nome antigo de `actor` nos links do ODSign.
  const f = useOdsFilters(['q', 'type', 'period', 'actor', 'user', 'account'] as const, ['type']);
  const q = useOdsPage<Props>('/atividades', f.query);
  const { connection, has } = useOds();
  const { canClients } = useSaPerms();
  const [detail, setDetail] = useState<Log | null>(null);
  const p = q.data;
  const v = f.values;
  const type = v.type === 'all' ? '' : v.type;
  const period = v.period === '7d' ? '' : v.period;
  const actor = v.actor || v.user;
  const filtered = !!(period || actor || v.account || v.q);
  const types: FilterGroup = {
    key: 'type',
    title: 'Tipo',
    allLabel: 'Todos os tipos',
    options: TYPES.map((t) => ({ ...t, count: p?.counts[t.value] })),
  };
  /** O escolhido no filtro, com o nome que o ODSign devolve. */
  const picked = (
    id: string,
    known: number | null | undefined,
    name: string | null | undefined,
  ): AcOption | null => (id ? { id, label: (String(known) === id && name) || `Código ${id}` } : null);
  const person = picked(actor, p?.filters.actor, p?.filters.actor_name);
  const account = picked(v.account, p?.filters.account, p?.filters.account_name);
  const canPickPerson = canClients && (has('accounts') || has('users'));
  const canPickAccount = canPickPerson || (canClients && connection.modules.includes('billing'));
  const fields: FilterField[] = [
    {
      key: 'actor',
      title: 'Pessoa',
      value: person?.label,
      onClear: () => f.set({ actor: null, user: null }),
      children: canPickPerson ? (
        <Autocomplete
          aria-label="Pessoa"
          placeholder="Nome, e-mail ou celular"
          minChars={2}
          value={person}
          onChange={(o) => f.set({ actor: o?.id ?? null, user: null })}
          load={loadOdsPeople}
        />
      ) : undefined,
    },
    {
      key: 'account',
      title: 'Conta',
      value: account?.label,
      onClear: () => f.set({ account: null }),
      children: canPickAccount ? (
        <Autocomplete
          aria-label="Conta"
          placeholder="Nome, e-mail ou CNPJ da conta"
          minChars={2}
          value={account}
          onChange={(o) => f.set({ account: o?.id ?? null })}
          load={loadOdsAccounts}
        />
      ) : undefined,
    },
  ];
  const columns: Column<Log>[] = [
    {
      key: 'when',
      header: 'Quando',
      width: COLUMN_WIDTH.dateTime,
      render: (l) => (
        <div>
          {relative(l.created_at)}
          <p className="m-0 text-xs text-muted-foreground">{dateTime(l.created_at)}</p>
        </div>
      ),
    },
    {
      key: 'who',
      header: 'Quem',
      width: COLUMN_WIDTH.secondary,
      render: (l) =>
        l.email ? (
          <div className="flex items-center gap-3">
            <Avatar name={l.user} src={l.avatar_url ?? undefined} decorative />
            <div className="min-w-0">
              {l.user}
              <p className="m-0 truncate text-xs text-muted-foreground">{l.email}</p>
            </div>
          </div>
        ) : (
          <span className="text-muted-foreground">{l.user}</span>
        ),
    },
    {
      key: 'action',
      header: 'Ação',
      render: (l) => (
        <span className="flex flex-wrap items-center gap-1">
          <span>{actionText(l)}</span>
          {l.impersonated && <Badge tone="warning">acesso de atendimento</Badge>}
        </span>
      ),
    },
    {
      key: 'target',
      header: 'Alvo',
      render: (l) => {
        if (l.target_label === null || !l.description) return '—';
        const to = targetPath(l, has);
        return to ? (
          <Link to={to} className="font-medium [overflow-wrap:anywhere]" onClick={(e) => e.stopPropagation()}>
            {l.description}
          </Link>
        ) : (
          <span className="[overflow-wrap:anywhere]">{l.description}</span>
        );
      },
    },
    { key: 'ip', header: 'IP', width: COLUMN_WIDTH.code, hideBelow: 'xl', render: (l) => l.ip ?? '—' },
  ];
  const detailPath = detail && targetPath(detail, has);
  return (
    <>
      <PageHeader title="Atividades" subtitle="Quem fez o quê no painel e nas contas." />
      <FilterSectionLayout group={types} value={type} onChange={(next) => f.set({ type: next })}>
        <Toolbar>
          <FilterButton
            title="Filtros das atividades"
            value={{ period }}
            onApply={f.set}
            onClear={f.clear}
            groups={[{ key: 'period', title: 'Período', options: PERIODS }]}
            fields={fields}
          />
          <SearchBox
            inputLabel="Ação, alvo, descrição ou IP"
            placeholder="Ação, alvo, descrição ou IP"
            value={v.q}
            onCommit={(value) => f.set({ q: value })}
          />
        </Toolbar>
        <Table
          caption="Atividades"
          columns={columns}
          rows={p?.logs.data ?? []}
          rowKey={(l) => String(l.id)}
          loading={!p && !q.isError}
          refreshing={q.isPlaceholderData}
          error={q.isError && !p ? <ErrorCard error={q.error} onRetry={q.refetch} /> : undefined}
          onRowClick={setDetail}
          rowLabel={(l) => `Ver detalhes do evento de ${l.user}`}
          empty={
            <EmptyState
              compact
              filtered={filtered}
              illustration={filtered ? undefined : 'history'}
              title="Nenhuma atividade encontrada"
              action={
                filtered && (
                  <Button variant="outline" onClick={f.clear}>
                    Limpar filtros
                  </Button>
                )
              }
            />
          }
        />
        <OdsPagination meta={p?.logs.meta} onPage={(page) => f.set({ page })} />
      </FilterSectionLayout>
      {detail && (
        <Modal open onClose={() => setDetail(null)} title="Detalhes do evento">
          <div className="stack-sm">
            <DescriptionList
              items={[
                ['Data e hora', dateTime(detail.created_at)],
                [
                  'Quem fez',
                  <>
                    {detail.user} {detail.email && <span className="muted">({detail.email})</span>}
                  </>,
                ],
                ['Ação', actionText(detail)],
                [
                  'Alvo',
                  detailPath ? (
                    <Link to={detailPath}>{detail.description}</Link>
                  ) : (
                    (detail.target_label !== null && detail.description) || '—'
                  ),
                ],
                ['Acesso de atendimento', detail.impersonated ? 'Sim' : 'Não'],
              ]}
            />
            <Disclosure title="Dados técnicos da solicitação">
              <DescriptionList
                items={[
                  ['Código da ação', <code>{detail.action}</code>],
                  ['Tipo do alvo', detail.target_type ?? '—'],
                  ['Código do alvo', detail.target_id ?? '—'],
                  ['IP', detail.ip ?? '—'],
                ]}
              />
            </Disclosure>
            {detail.changes && (
              <Card
                compact
                title="Alterações"
                rows={Object.entries(detail.changes).map(([key, value]) => [key, changeText(value)])}
              />
            )}
          </div>
        </Modal>
      )}
    </>
  );
}
