import { collectCursorResults } from '@/lib/bulkSelection';
import { BulkTable as Table } from '@/components/BulkTable';
import { Tooltip, COLUMN_WIDTH } from '@orvya/ui';
import { ErrorCard } from '@/components/ErrorCard';
import { SearchField } from '@orvya/ui';
import { useDebounced } from '@/lib/useDebounced';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { usePagedQuery } from '@/lib/usePagedQuery';
import {
  Icon,
  RowMenu,
  Autocomplete,
  Button,
  EmptyState,
  FilterButton,
  FilterChecklist,
  FilterChoice,
  FilterPeriod,
  PageHeader,
  Pagination,
  Sub,
  TableCount,
  type AcOption,
  type Column,
} from '@orvya/ui';
import { api } from '@/lib/api';
import { date, relative } from '@/lib/format';
import { suggest } from '@/lib/lookups';
import { useQuickAdd } from '@/app/quickAdd';
import { WAITING_ON_LABEL, type ConsultationListItem, type ConsultationsPage, type WaitingOn } from './types';
import { WaitingBadge } from './WaitingBadge';
import { useTags } from '../tags/api';
import { TagChips, TagLabel } from '../tags/TagChips';
import { applyTagChoice } from '../tags/BulkTagModal';
import { useTagPrompt } from '../tags/useTagPrompt';
import { titleCell } from '@/modules/matters/styles';

import { AddButton } from '@/components/AddButton';
import { ListPageActions } from '@/modules/views/ListPageActions';
import { hideColumns } from '@/modules/views/ColumnsMenu';
import { useHiddenColumns } from '@/modules/views/useListViews';
import { useUrlFilters } from '@/modules/views/useUrlFilters';
import { ManageSettings } from '@/modules/admin/ManageSettings';
const STATUS = [
  { value: 'ACTIVE', label: 'Ativos' },
  { value: 'CLOSED', label: 'Encerrados' },
  { value: 'ALL', label: 'Todos' },
] as const;
type Status = (typeof STATUS)[number]['value'];

type Waiting = '' | WaitingOn | 'NONE';
const WAITING: { value: Waiting; label: string }[] = [
  { value: '', label: 'Todos' },
  { value: 'CLIENT', label: WAITING_ON_LABEL.CLIENT },
  { value: 'OFFICE', label: WAITING_ON_LABEL.OFFICE },
  { value: 'NONE', label: 'Sem espera' },
];

/** Parâmetros da URL que as visões salvas guardam. */
const CONSULTATION_VIEW_KEYS = [
  'q',
  'status',
  'clientId',
  'clientName',
  'from',
  'to',
  'waitingOn',
  'tagIds',
  'mine',
];
/** Colunas que a visão pode esconder (o assunto fica sempre). */
const CONSULTATION_COLUMNS = [
  { key: 'clients', label: 'Clientes' },
  { key: 'last', label: 'Último registro' },
  { key: 'resp', label: 'Responsável' },
];

/** Lista de atendimentos (doc 01 §3.14): status, cliente, período; colunas Assunto | Clientes | Último registro | Responsável. */
export default function ConsultationsListPage() {
  const navigate = useNavigate();
  const quickAdd = useQuickAdd();
  // Filtros na URL (como em processos): a visão salva guarda e restaura todos eles.
  const url = useUrlFilters('consultations.page');
  const { hidden } = useHiddenColumns();
  const status = (url.get('status') || 'ACTIVE') as Status;
  const urlQ = url.get('q');
  const [q, setQ] = useState(urlQ);
  const dq = useDebounced(q, 350);
  useEffect(() => setQ(urlQ), [urlQ]);
  useEffect(() => {
    if (dq !== urlQ) url.set({ q: dq.trim() });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dq]);
  const client: AcOption | null = url.get('clientId')
    ? { id: url.get('clientId'), label: url.get('clientName') }
    : null;
  const from = url.get('from') || null;
  const to = url.get('to') || null;
  const waitingOn = url.get('waitingOn') as Waiting;
  const tagIds = url.get('tagIds') ? url.get('tagIds').split(',') : [];
  const mine = url.get('mine') === 'true';
  const tags = useTags();
  const tagPrompt = useTagPrompt('CONSULTATION');
  const filters = {
    status,
    q: urlQ || undefined,
    clientId: client?.id,
    from: from ?? undefined,
    to: to ?? undefined,
    waitingOn: waitingOn || undefined,
    tagIds: tagIds.join(',') || undefined,
    mine: mine || undefined,
  };
  const {
    query,
    rows: items,
    total,
    data,
    pagination,
  } = usePagedQuery({
    queryKey: ['consultations', filters],
    queryFn: (page, signal) =>
      api.get<ConsultationsPage>('/consultations', { ...filters, ...page }, { signal }),
  });
  const grand = data?.grandTotal ?? 0;
  const add = () => quickAdd('CONSULTATION');

  const columns: Column<ConsultationListItem>[] = [
    {
      key: 'subject',
      header: 'Assunto',
      render: (c) => (
        <span className={titleCell}>
          <strong>{c.subject}</strong>
          <Sub>
            {c.status === 'ACTIVE' ? 'Ativo' : `Encerrado em ${date(c.closedAt)}`}
            {c.matter ? ` · ${c.matter.title}` : ''}
          </Sub>
          {(c.waitingOn || !!c.tags?.length) && (
            <span className="mt-1 flex flex-wrap items-center gap-1">
              <WaitingBadge waitingOn={c.waitingOn} since={c.waitingSince} />
              <TagChips tags={c.tags} max={3} />
            </span>
          )}
        </span>
      ),
    },
    {
      key: 'clients',
      width: '21%',
      header: 'Clientes',
      render: (c) => c.clients.map((x) => x.name).join(', '),
    },
    {
      key: 'last',
      header: 'Último registro',
      width: COLUMN_WIDTH.dateTime,
      render: (c) =>
        c.lastNoteAt ? (
          <Tooltip content={new Date(c.lastNoteAt).toLocaleString('pt-BR')}>
            <span>{relative(c.lastNoteAt)}</span>
          </Tooltip>
        ) : (
          '—'
        ),
    },
    {
      key: 'resp',
      header: 'Responsável',
      width: COLUMN_WIDTH.person,
      render: (c) => c.responsibleName ?? '—',
    },
  ];

  const filtering =
    status !== 'ACTIVE' || !!dq || !!client || !!from || !!to || !!waitingOn || tagIds.length > 0 || mine;
  if (!query.isLoading && !query.isError && grand === 0 && !filtering)
    return (
      <>
        <PageHeader title="Atendimentos" />
        <EmptyState
          illustration="consultations"
          title="Agilize e organize seus atendimentos"
          description="Registre as conversas com clientes e vincule documentos e atividades."
          action={
            <Button icon={<Icon name="plus" />} onClick={add}>
              Adicionar atendimento
            </Button>
          }
        />
      </>
    );

  return (
    <>
      <PageHeader title="Atendimentos" actions={<ManageSettings module="consultations" />} />
      <SearchField
        inputLabel="Pesquisar atendimentos"
        value={q}
        onChange={setQ}
        filters={
          <>
            {/* A situação padrão (Ativos) também é uma restrição em vigor: conta como filtro, e tirá-la mostra todos. */}
            <FilterButton
              title="Filtros dos atendimentos"
              fields={[
                {
                  key: 'status',
                  title: 'Situação',
                  value: status === 'ALL' ? '' : STATUS.find((x) => x.value === status)?.label,
                  onClear: () => url.set({ status: 'ALL' }),
                  children: (
                    <FilterChoice
                      label="Situação"
                      options={STATUS}
                      value={status}
                      onChange={(next) => url.set({ status: next === 'ACTIVE' ? null : next })}
                    />
                  ),
                },
                {
                  key: 'waitingOn',
                  title: 'De quem é a vez',
                  value: waitingOn && WAITING.find((x) => x.value === waitingOn)?.label,
                  onClear: () => url.set({ waitingOn: null }),
                  children: (
                    <FilterChoice
                      label="De quem é a vez"
                      options={WAITING}
                      value={waitingOn}
                      onChange={(next) => url.set({ waitingOn: next })}
                    />
                  ),
                },
                {
                  key: 'created',
                  title: 'Criados',
                  value:
                    from && to
                      ? `de ${date(from)} a ${date(to)}`
                      : from
                        ? `a partir de ${date(from)}`
                        : to
                          ? `até ${date(to)}`
                          : '',
                  onClear: () => url.set({ from: null, to: null }),
                  children: <FilterPeriod label="Criados" from={from} to={to} onChange={url.set} />,
                },
                {
                  key: 'client',
                  title: 'Cliente',
                  value: client?.label,
                  onClear: () => url.set({ clientId: null, clientName: null }),
                  children: (
                    <Autocomplete
                      aria-label="Cliente"
                      placeholder="Todos os clientes"
                      value={client}
                      onChange={(next) => url.set({ clientId: next?.id, clientName: next?.label })}
                      load={suggest('contact')}
                    />
                  ),
                },
                ...(tags.data?.length || tagIds.length
                  ? [
                      {
                        key: 'tagIds',
                        title: 'Etiquetas',
                        value: tagIds
                          .map((id) => tags.data?.find((tag) => tag.id === id)?.name ?? 'etiqueta removida')
                          .join(', '),
                        onClear: () => url.set({ tagIds: null }),
                        children: (
                          <FilterChecklist
                            label="Etiquetas"
                            options={(tags.data ?? []).map((tag) => ({
                              value: tag.id,
                              label: tag.name,
                              content: <TagLabel tag={tag} />,
                            }))}
                            value={tagIds}
                            onChange={(next) => url.set({ tagIds: next.join(',') })}
                          />
                        ),
                      },
                    ]
                  : []),
              ]}
              onClear={
                filtering
                  ? () => {
                      setQ('');
                      url.set(Object.fromEntries(CONSULTATION_VIEW_KEYS.map((key) => [key, null])));
                    }
                  : undefined
              }
            />
            <ListPageActions
              // "+" primeiro no grupo da direita, na linha da pesquisa (16/12/2026; antes, no cabeçalho da página).
              primaryAction={<AddButton label="Adicionar atendimento" onClick={add} />}
              extraActions={
                <RowMenu
                  label="Mais ações dos atendimentos"
                  items={[
                    {
                      label: 'Lixeira',
                      icon: <Icon name="trash-alt" />,
                      onClick: () => navigate('/app/trash?type=CONSULTATION'),
                    },
                  ]}
                />
              }
              columns={CONSULTATION_COLUMNS}
            />
          </>
        }
      />
      <div style={{ marginTop: 'var(--space-6)' }}>
        <TableCount>
          {total} de {grand} atendimentos
        </TableCount>
      </div>
      <Table
        selectionScope={filters}
        selectionTotal={total}
        loadAll={(signal) =>
          collectCursorResults(
            (cursor) =>
              api.get<ConsultationsPage>('/consultations', { ...filters, cursor, limit: 100 }, { signal }),
            signal,
          )
        }
        onBulkComplete={() => query.refetch()}
        bulkActions={[
          {
            label: 'Etiquetar',
            confirmInPrepare: true,
            prepare: async (rows) => {
              const choice = await tagPrompt.prompt(rows);
              if (!choice) return null;
              return async (row) => {
                const result = await applyTagChoice('CONSULTATION', [row.id], choice);
                if (result.failed.length) throw new Error(result.failed[0].message);
              };
            },
            run: () => Promise.resolve(),
          },
          {
            label: 'Encerrar atendimentos',
            one: 'Encerrar atendimento',
            when: (row) => !!row.permissions?.canEdit && row.status === 'ACTIVE',
            run: (row) => api.post(`/consultations/${row.id}/close`),
          },
          {
            label: 'Reabrir atendimentos',
            one: 'Reabrir atendimento',
            when: (row) => !!row.permissions?.canEdit && row.status === 'CLOSED',
            run: (row) => api.post(`/consultations/${row.id}/reopen`),
          },
          {
            label: 'Excluir atendimentos',
            one: 'Excluir atendimento',
            danger: true,
            confirmation:
              'Os atendimentos selecionados e os registros deles vão para a lixeira, onde ficam por 30 dias.',
            when: (row) => !!row.permissions?.canDelete,
            run: (row) => api.del(`/consultations/${row.id}`),
          },
        ]}
        caption="Atendimentos"
        columns={hideColumns(columns, hidden)}
        rows={items}
        rowKey={(c) => c.id}
        loading={query.isLoading || query.isPlaceholderData}
        error={query.isError ? <ErrorCard error={query.error} onRetry={() => query.refetch()} /> : undefined}
        onRowClick={(c) => navigate(`/app/consultations/${c.id}`)}
        empty={<EmptyState compact filtered title="Nenhum atendimento encontrado" />}
      />
      <Pagination {...pagination} />
      {tagPrompt.element}
    </>
  );
}
