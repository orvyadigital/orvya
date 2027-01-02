import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  Autocomplete,
  Avatar,
  Badge,
  Button,
  Disclosure,
  EmptyState,
  Field,
  FilterButton,
  PageHeader,
  Pagination,
  Table,
  TextInput,
  Toolbar,
  type Column,
  type FilterGroup,
  COLUMN_WIDTH,
} from '@orvya/ui';
import { api } from '@/lib/api';
import { dateTime, relative } from '@/lib/format';
import { platformDay } from '../../format';
import { officePath } from '../../paths';
import { CsvButton, ErrorCard, useSaPerms, type AdminPage } from '../../ui';
import { AuditDetailModal, type AuditItem } from '../../components/shared';
import { loadTenants, loadUsers } from '../../components/lookups';
import { FilterSectionLayout, useListParams } from '../../kit';
import { AREAS } from './areas';

const PERIODS: { value: string; label: string; days: number }[] = [
  { value: 'today', label: 'Hoje', days: 0 },
  { value: '7d', label: 'Últimos 7 dias', days: 7 },
  { value: '30d', label: 'Últimos 30 dias', days: 30 },
  { value: '90d', label: 'Últimos 90 dias', days: 90 },
  { value: '365d', label: 'Último ano', days: 365 },
];

/** Período escolhido → intervalo aceito pela API (dias inteiros, no máximo um ano). */
function periodRange(period: string) {
  const days = PERIODS.find((p) => p.value === period)?.days ?? 7;
  return { from: platformDay(days), to: platformDay() };
}

const FILTERS = [
  'period',
  'action',
  'actorId',
  'actorLabel',
  'tenantId',
  'tenantLabel',
  'origin',
  'entity',
  'entityId',
] as const;
/** A área fica no menu lateral, não nos filtros (o mesmo `action` na URL e na API): "Limpar filtros" a mantém. */
const KEEP = ['action'] as const;
const AREA_GROUP: FilterGroup = { key: 'action', title: 'Área', allLabel: 'Todas as áreas', options: AREAS };

/** Grupos de escolha única do painel de filtros (o período padrão, 7 dias, não vai para a URL). */
const GROUPS: FilterGroup[] = [
  {
    key: 'period',
    title: 'Período',
    options: PERIODS.map((p) => ({ value: p.value === '7d' ? '' : p.value, label: p.label })),
  },
  {
    key: 'origin',
    title: 'Origem',
    allLabel: 'Todas as origens',
    options: [
      { value: 'platform', label: 'Só do painel, sem escritório' },
      { value: 'impersonation', label: 'Só acessos de atendimento' },
    ],
  },
];

/**
 * Atividades: histórico administrativo com autor, ação, alvo e data, separado por área no menu lateral. O detalhe
 * (antes e depois) abre sob demanda, sem segredos: credenciais e tokens já chegam ocultos da API.
 */
export default function ActivityPage() {
  const list = useListParams(FILTERS, { keep: KEEP });
  const perms = useSaPerms();
  const [open, setOpen] = useState<string | null>(null);
  const [entity, setEntity] = useState(list.filters.entity);
  const [entityId, setEntityId] = useState(list.filters.entityId);
  const f = list.filters;
  const query = useMemo(() => {
    const out: Record<string, string> = {
      ...periodRange(f.period || '7d'),
      page: String(list.page),
      pageSize: String(list.pageSize),
    };
    if (f.action) out.action = f.action;
    const except = AREAS.find((area) => area.value === f.action)?.except;
    if (except) out.actionExcept = except;
    if (f.actorId) out.actorId = f.actorId;
    if (f.tenantId) out.tenantId = f.tenantId;
    if (f.origin === 'platform') out.platformOnly = '1';
    if (f.origin === 'impersonation') out.impersonationOnly = '1';
    if (f.entity) out.entity = f.entity;
    if (f.entityId) out.entityId = f.entityId;
    return out;
  }, [f, list.page, list.pageSize]);
  const q = useQuery({
    queryKey: ['sa', 'audit-logs', query],
    queryFn: ({ signal }) => api.get<AdminPage<AuditItem>>('/superadmin/audit-logs', query, { signal }),
    placeholderData: keepPreviousData,
  });
  const columns: Column<AuditItem>[] = [
    {
      key: 'when',
      header: 'Quando',
      width: COLUMN_WIDTH.dateTime,
      render: (r) => (
        <span className="whitespace-nowrap">
          {relative(r.createdAt)}
          <span className="block text-xs text-muted-foreground">{dateTime(r.createdAt)}</span>
        </span>
      ),
    },
    {
      key: 'actor',
      header: 'Quem',
      width: COLUMN_WIDTH.person,
      render: (r) =>
        r.actor ? (
          <span className="flex items-center gap-3 lg:min-w-48">
            <Avatar name={r.actor.name} decorative />
            <span className="min-w-0">
              <span className="block">{r.actor.name}</span>
              {r.actor.email && (
                <span className="block truncate text-xs text-muted-foreground">{r.actor.email}</span>
              )}
            </span>
          </span>
        ) : (
          <span className="text-muted-foreground">Sistema</span>
        ),
    },
    {
      key: 'action',
      header: 'Ação',
      render: (r) => (
        <span className="flex flex-wrap items-center gap-1">
          <span>{r.summary ?? r.actionLabel ?? r.action}</span>
          {r.impersonator && <Badge tone="warning">acesso de atendimento</Badge>}
        </span>
      ),
    },
    {
      key: 'tenant',
      header: 'Escritório',
      width: COLUMN_WIDTH.secondary,
      render: (r) =>
        r.tenant ? (
          perms.canClients ? (
            <Link to={officePath(r.tenant.id)} className="font-medium" onClick={(e) => e.stopPropagation()}>
              {r.tenant.name}
            </Link>
          ) : (
            r.tenant.name
          )
        ) : (
          '—'
        ),
    },
    {
      key: 'ip',
      header: 'IP',
      width: COLUMN_WIDTH.code,
      hideBelow: 'lg',
      render: (r) => <span className="font-mono text-xs">{r.ip ?? '—'}</span>,
    },
  ];
  return (
    <>
      <PageHeader
        title="Atividades"
        subtitle="Quem fez o quê no painel e nos escritórios."
        actions={<CsvButton path="/superadmin/audit-logs/export.csv" query={query} name="atividades" />}
      />
      <FilterSectionLayout
        group={AREA_GROUP}
        value={f.action}
        onChange={(action) => list.setFilter({ action })}
      >
        <Toolbar>
          <FilterButton
            title="Filtros das atividades"
            groups={GROUPS}
            value={f}
            // O que é só do painel não tem escritório: escolher um tira o outro.
            onApply={(next) =>
              list.setFilter(
                next.origin === 'platform' ? { ...next, tenantId: null, tenantLabel: null } : next,
              )
            }
            fields={[
              {
                key: 'actorId',
                title: 'Pessoa',
                value: f.actorId && (f.actorLabel || f.actorId),
                onClear: () => list.setFilter({ actorId: null, actorLabel: null }),
                children: (
                  <Autocomplete
                    aria-label="Pessoa"
                    placeholder="Digite ao menos 2 letras"
                    minChars={2}
                    value={f.actorId ? { id: f.actorId, label: f.actorLabel || f.actorId } : null}
                    onChange={(o) => list.setFilter({ actorId: o?.id, actorLabel: o?.label })}
                    load={loadUsers}
                  />
                ),
              },
              {
                key: 'tenantId',
                title: 'Escritório',
                value: f.tenantId && (f.tenantLabel || f.tenantId),
                onClear: () => list.setFilter({ tenantId: null, tenantLabel: null }),
                children: (
                  <Autocomplete
                    aria-label="Escritório"
                    placeholder="Digite ao menos 2 letras"
                    minChars={2}
                    value={f.tenantId ? { id: f.tenantId, label: f.tenantLabel || f.tenantId } : null}
                    onChange={(o) =>
                      list.setFilter({
                        tenantId: o?.id,
                        tenantLabel: o?.label,
                        ...(o && f.origin === 'platform' && { origin: null }),
                      })
                    }
                    load={loadTenants}
                  />
                ),
              },
              {
                key: 'item',
                title: 'Item',
                value: f.entity || f.entityId ? `${f.entity || '—'} ${f.entityId}`.trim() : '',
                onClear: () => {
                  setEntity('');
                  setEntityId('');
                  list.setFilter({ entity: null, entityId: null });
                },
              },
            ]}
            onClear={() => {
              setEntity('');
              setEntityId('');
              list.clear();
            }}
          />
        </Toolbar>
        <Disclosure
          title="Localizar um item específico"
          defaultOpen={!!(f.entity || f.entityId)}
          className="mb-2"
        >
          <form
            className="mt-2 flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              list.setFilter({ entity: entity.trim() || null, entityId: entityId.trim() || null });
            }}
          >
            <Field label="Tipo do item" hint="Ex.: Tenant, User, Plan">
              <TextInput
                aria-label="Tipo do item"
                value={entity}
                onChange={(e) => setEntity(e.target.value)}
                className="w-48"
              />
            </Field>
            <Field label="Código do item">
              <TextInput
                aria-label="Código do item"
                value={entityId}
                onChange={(e) => setEntityId(e.target.value)}
                className="w-56"
              />
            </Field>
            <Button type="submit" variant="outline">
              Aplicar
            </Button>
          </form>
        </Disclosure>
        <Table
          caption="Atividades"
          columns={columns}
          rows={q.data?.data ?? []}
          rowKey={(r) => r.id}
          loading={!q.data && !q.isError}
          refreshing={q.isPlaceholderData}
          error={q.isError && !q.data ? <ErrorCard error={q.error} onRetry={q.refetch} /> : undefined}
          onRowClick={(r) => setOpen(r.id)}
          rowLabel={(r) => `Ver detalhes: ${r.summary ?? r.actionLabel ?? r.action}`}
          empty={
            list.hasFilters ? (
              <EmptyState compact filtered title="Nenhuma atividade encontrada" />
            ) : (
              <EmptyState compact illustration="history" title="Nenhuma atividade no período" />
            )
          }
        />
        {q.data && (
          <Pagination
            page={q.data.page}
            pageSize={q.data.pageSize}
            total={q.data.total}
            onPage={list.setPage}
            onPageSize={list.setPageSize}
          />
        )}
      </FilterSectionLayout>
      <AuditDetailModal id={open} onClose={() => setOpen(null)} />
    </>
  );
}
