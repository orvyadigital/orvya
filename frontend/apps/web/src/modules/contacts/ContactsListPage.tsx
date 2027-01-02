import { SearchBox } from '@orvya/ui';
import { collectCursorResults, runIdBatches, settleSelection } from '@/lib/bulkSelection';
import { useAllResultsSelection } from '@/lib/useAllResultsSelection';
import { usePerms } from '@/lib/auth';
import { ErrorCard } from '@/components/ErrorCard';
import { PreviewButton } from '@/components/RecordPreview';
import { useDebounced } from '@/lib/useDebounced';
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ColumnsMenu, hideColumns } from '@/modules/views/ColumnsMenu';
import { useHiddenColumns } from '@/modules/views/useListViews';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { usePagedQuery } from '@/lib/usePagedQuery';
import {
  RowMenu,
  Icon,
  BulkBar,
  Button,
  Dropdown,
  EmptyState,
  CircleIconButton,
  FilterPills,
  Pagination,
  Table,
  useConfirm,
  useToast,
  type FilterGroup,
  type IconName,
  type MenuItem,
} from '@orvya/ui';
import { CONTACT_NOTIFICATION_TYPE_LABEL, type ContactBatchInput } from '@orvya/shared';
import { api, errorMessage } from '@/lib/api';
import { dateTime, relative } from '@/lib/format';
import { ContactPreview } from './ContactPreview';
import { useContactOverview } from './useContactOverview';
import { ImportModal } from './ImportModal';
import { phoneTypeLabel, type ContactListItem, type ContactsPage, type Phone } from './types';

import { AddActionButton } from '@/components/AddButton';
import { tagFilterGroup, useTags } from '../tags/api';
import { TagChips } from '../tags/TagChips';
import { BulkTagModal } from '../tags/BulkTagModal';
import { ManageSettings } from '@/modules/admin/ManageSettings';
import { SettingsActions } from '@/components/SettingsSection';
import { NameAvatar } from '@/modules/whatsapp/ContactAvatar';
import { ContactsLayout } from './ContactsLayout';
import { SegmentModal } from './SegmentModal';
import {
  sameParams,
  savedSegmentHref,
  savedSegmentsKey,
  segmentHref,
  segmentParams,
  segmentTitle,
  useSavedSegments,
  type SavedSegment,
} from './segments';
const KIND_OPTS = [
  { value: '', label: 'Todos' },
  { value: 'PERSON', label: 'Pessoas' },
  { value: 'COMPANY', label: 'Empresas' },
];
const CLIENT_OPTS = [
  { value: '', label: 'Todos' },
  { value: 'true', label: 'Cliente' },
  { value: 'false', label: 'Contato' },
];
const NOTIF_OPTS = [
  { value: '', label: 'Todos' },
  { value: 'WITH', label: 'Com notificação' },
  { value: 'WITHOUT', label: 'Sem notificação' },
];
const NOTIF_TYPE_OPTS = [
  { value: '', label: 'Todas' },
  ...Object.entries(CONTACT_NOTIFICATION_TYPE_LABEL).map(([value, label]) => ({ value, label })),
];
/** Aviso único da ação em lote: do envio ao resultado agregado. */
const BATCH_TOAST = 'contacts-batch';
const contactsCount = (n: number) => `${n.toLocaleString('pt-BR')} ${n === 1 ? 'contato' : 'contatos'}`;
const BATCH_RUNNING: Record<ContactBatchInput['action'], (n: number) => string> = {
  DELETE: (n) => `Excluindo ${contactsCount(n)}`,

  SET_CLIENT: (n) => `Definindo ${contactsCount(n)} como ${n === 1 ? 'cliente' : 'clientes'}`,
  SET_CONTACT: (n) => `Definindo ${contactsCount(n)} como ${n === 1 ? 'contato' : 'contatos'}`,
};

/** Colunas que a visão pode esconder (o nome fica sempre). */
const CONTACT_COLUMNS = [
  { key: 'kind', label: 'Tipo' },
  { key: 'tags', label: 'Etiquetas' },
  { key: 'phone', label: 'Telefone' },
  { key: 'email', label: 'Email' },
];
const LAST_COLUMN = { key: 'last', label: 'Última interação' };
const FILTERS: FilterGroup[] = [
  { key: 'kind', title: 'Pessoa ou empresa', icon: <Icon name="users" />, options: KIND_OPTS },
  { key: 'isClient', title: 'Tipo', icon: <Icon name="user" />, options: CLIENT_OPTS },
  { key: 'notifications', title: 'Notificações', icon: <Icon name="bell" />, options: NOTIF_OPTS },
  {
    key: 'notificationType',
    title: 'Tipo de notificação',
    icon: <Icon name="bell" />,
    options: NOTIF_TYPE_OPTS,
  },
];
/** Quem ficou sem WhatsApp, e-mail ou atendimento: a lista de quem procurar. */
const NO_INTERACTION: FilterGroup = {
  key: 'noInteraction',
  title: 'Sem interação',
  icon: <Icon name="clock" />,
  options: [
    { value: '', label: 'Todos' },
    { value: '30', label: 'Há 30 dias' },
    { value: '90', label: 'Há 90 dias' },
    { value: '180', label: 'Há 180 dias' },
    { value: 'EVER', label: 'Nunca houve' },
  ],
};
type FilterValues = Record<
  'kind' | 'isClient' | 'notifications' | 'notificationType' | 'tagIds' | 'noInteraction',
  string
>;
/** Só o número, numa linha: o tipo (celular, fixo…) fica na dica, para a linha da lista não crescer. */
const PhoneCell = ({ phone }: { phone?: Phone }) =>
  phone ? (
    <span className="whitespace-nowrap" title={phoneTypeLabel(phone.type) || undefined}>
      {phone.number}
    </span>
  ) : (
    <>—</>
  );

/** Cabeçalho de coluna com o ícone do dado, como na Intercom. */
const head = (icon: IconName, label: string) => ({
  label,
  header: (
    <span className="inline-flex items-center gap-1.5">
      <Icon name={icon} className="size-4 shrink-0" aria-hidden />
      {label}
    </span>
  ),
});

/**
 * Lista de contatos (doc 01 §3.7), no método da Intercom (02/01/2027, pedido do dono): o segmento aberto dá o título, os filtros
 * ficam à vista e podem virar um segmento salvo.
 */
export default function ContactsListPage() {
  const navigate = useNavigate();
  const perms = usePerms();
  const toast = useToast();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const [sp, setSp] = useSearchParams();
  const location = useLocation();
  const [q, setQ] = useState(sp.get('q') ?? '');
  const dq = useDebounced(q);
  const urlQuery = sp.get('q') ?? '';
  useEffect(() => setQ(urlQuery), [urlQuery]);
  useEffect(() => {
    if (dq !== (sp.get('q') ?? ''))
      setSp(
        (previous) => {
          const next = new URLSearchParams(previous);
          next.delete('contacts.page');
          if (dq) next.set('q', dq);
          else next.delete('q');
          return next;
        },
        { replace: true },
      );
  }, [dq]);
  const [selected, setSelected] = useState<string[]>([]);
  const [importOpen, setImportOpen] = useState(false);
  /** Contatos que recebem as etiquetas: os selecionados ou só o do botão direito. */
  const [tagging, setTagging] = useState<string[] | null>(null);
  const tags = useTags();
  const tagGroup = tagFilterGroup(tags.data, sp.get('tagIds') ?? '');
  const overview = useContactOverview();
  const filterGroups = [...FILTERS, ...(overview ? [NO_INTERACTION] : []), ...(tagGroup ? [tagGroup] : [])];
  const [preview, setPreview] = useState<ContactListItem | null>(null);
  // A lupa do menu abre a pesquisa no lugar do título; vinda de outra página do módulo, ela já chega aberta.
  const [searching, setSearching] = useState(false);
  const askedSearch = !!(location.state as { search?: boolean } | null)?.search;
  useEffect(() => {
    if (askedSearch) setSearching(true);
  }, [askedSearch, location.key]);
  const [naming, setNaming] = useState<{ segment?: SavedSegment } | null>(null);

  const kind = sp.get('kind') ?? '';
  const isClient = sp.get('isClient') ?? '';
  const notifications = sp.get('notifications') ?? '';
  const notificationType = sp.get('notificationType') ?? '';
  const tagIds = sp.get('tagIds') ?? '';
  const noInteraction = overview ? (sp.get('noInteraction') ?? '') : '';
  const [sortKey, sortDir] = (sp.get('sort') ?? 'name:asc').split(':');
  const sort = {
    key: sortKey === 'lastInteractionAt' ? sortKey : 'name',
    dir: sortDir === 'desc' ? ('desc' as const) : ('asc' as const),
  };
  // Aba "Meus" das visões: contatos cadastrados por mim.
  const mine = sp.get('mine') === 'true';
  const { hidden } = useHiddenColumns();
  const filterValues: FilterValues = {
    kind,
    isClient,
    notifications,
    notificationType,
    tagIds,
    noInteraction,
  };
  const view = sp.get('view') ?? '';
  const savedSegment = useSavedSegments(!!view).data?.find((segment) => segment.id === view);
  const params = segmentParams(sp);
  const changed = savedSegment
    ? !sameParams(params, savedSegment.config.params)
    : !!(notifications || notificationType || tagIds || noInteraction || mine);

  const setParams = (patch: Partial<Record<string, string>>) => {
    const n = new URLSearchParams(sp);
    n.delete('contacts.page');
    // Leva junto a busca ainda em espera: o envio atrasado dela partiria da URL antiga e apagaria este filtro.
    if (q) n.set('q', q);
    else n.delete('q');
    for (const [k, v] of Object.entries(patch)) {
      if (v) n.set(k, v);
      else n.delete(k);
    }
    setSp(n, { replace: true });
    setSelected([]);
  };
  useEffect(
    () => setSelected([]),
    [dq, kind, isClient, notifications, notificationType, tagIds, noInteraction, mine],
  );
  const filters = {
    q: urlQuery || undefined,
    kind: kind || undefined,
    isClient: isClient || undefined,
    notifications: notifications || undefined,
    notificationType: notificationType || undefined,
    tagIds: tagIds || undefined,
    mine: mine || undefined,
    noInteraction: noInteraction || undefined,
  };
  // Por nome já é a ordem da API.
  const order = overview && sp.get('sort') ? `${sort.key}:${sort.dir}` : undefined;
  const { query, rows, total, data, pagination } = usePagedQuery({
    queryKey: ['contacts', filters, order],
    queryFn: (page, signal) =>
      api.get<ContactsPage>('/contacts', { ...filters, sort: order, ...page }, { signal }),
  });
  const allResults = useAllResultsSelection({
    scope: filters,
    selected,
    onChange: setSelected,
    loadAll: (signal) =>
      collectCursorResults(
        (cursor) => api.get<ContactsPage>('/contacts', { ...filters, limit: 50, cursor }, { signal }),
        signal,
      ),
  });
  const totalAll = data?.totalAll ?? 0;
  const hasFilters = !!(
    dq ||
    kind ||
    isClient ||
    notifications ||
    notificationType ||
    tagIds ||
    noInteraction ||
    mine
  );
  const exportSheet = () =>
    void toast
      .promise(api.download('/contacts/export', filters, 'contatos.xlsx'), {
        loading: 'Preparando a planilha…',
        success: 'Planilha baixada.',
      })
      .catch(() => undefined);

  const segmentChange = useMutation({
    mutationFn: ({ run }: { run: () => Promise<unknown>; done: string }) => run(),
    onSuccess: (_r, { done }) => toast.success(done),
    onError: (error) => toast.error(errorMessage(error)),
    onSettled: () => qc.invalidateQueries({ queryKey: savedSegmentsKey }),
  });
  const updateSegment = (segment: SavedSegment) =>
    segmentChange.mutate({
      run: () => api.put(`/saved-views/${segment.id}`, { config: { params } }),
      done: 'Segmento atualizado.',
    });
  const removeSegment = async (segment: SavedSegment) => {
    if (
      !(await confirm({
        title: `Excluir o segmento “${segment.name}”?`,
        message: 'Os contatos dele continuam na lista. Só o filtro salvo é excluído.',
        confirmLabel: 'Excluir',
        danger: true,
      }))
    )
      return;
    segmentChange.mutate(
      { run: () => api.del(`/saved-views/${segment.id}`), done: 'Segmento excluído.' },
      { onSuccess: () => navigate(segmentHref(), { replace: true }) },
    );
  };

  const batch = useMutation({
    mutationFn: async ({ action, ids }: { action: ContactBatchInput['action']; ids: string[] }) => {
      if (perms.readOnly) throw new Error('Escritório em modo somente leitura.');
      const scope = JSON.stringify(filters);
      const result = await runIdBatches(
        ids,
        100,
        (batchIds) =>
          api.post<{ updated: string[]; failed: { id: string; message: string }[] }>('/contacts/batch', {
            ids: batchIds,
            action,
          }),
        (done, total) => {
          if (done < total)
            toast.loading(`${BATCH_RUNNING[action](total)}… ${done} de ${total}`, { id: BATCH_TOAST });
        },
      );
      return {
        scope,
        total: ids.length,
        updated: result.results.flatMap((item) => item.updated),
        failed: [
          ...result.failed.map((id) => ({ id, message: 'Não foi possível processar este contato.' })),
          ...result.results.flatMap((item) => item.failed),
        ],
      };
    },
    onMutate: ({ action, ids }) =>
      toast.loading(`${BATCH_RUNNING[action](ids.length)}…`, { id: BATCH_TOAST }),
    onSuccess: (result, { action, ids }, id) => {
      if (result.scope === JSON.stringify(filters))
        setSelected(
          settleSelection(
            ids,
            result.failed.map((item) => item.id),
          ),
        );

      qc.invalidateQueries({ queryKey: ['contacts'] });
      const ok = result.updated.length,
        failed = result.failed.length;
      const [one, many, verb] =
        action === 'DELETE'
          ? ['excluído', 'excluídos', 'excluído']
          : ['atualizado', 'atualizados', 'alterado'];
      const description = result.failed[0]?.message;
      if (!failed)
        toast.success(`${ok} ${ok === 1 ? `contato ${one}` : `contatos ${many}`} com sucesso.`, { id });
      else if (ok)
        toast.warning(
          `${ok} de ${result.total} contatos ${many}. ${failed} não ${failed === 1 ? `pôde ser ${verb}` : `puderam ser ${verb}s`}.`,
          { id, description },
        );
      else
        toast.error(
          failed === 1 ? `O contato não foi ${verb}.` : `Nenhum dos ${failed} contatos foi ${verb}.`,
          { id, description },
        );
    },
    onError: (error, _a, id) => toast.error(errorMessage(error), { id }),
  });

  /** Ações em lote; com `row` (botão direito), só as que cabem naquele contato e só nele. */
  const contactActions = (ids: string[], row?: ContactListItem): MenuItem[] => {
    const locked = !!row && row.canEdit === false;
    return [
      {
        label: row ? 'Definir como cliente' : 'Definir como clientes',
        icon: <Icon name="user" />,
        hidden: !!row && (row.isClient || locked),
        onClick: () => batch.mutate({ action: 'SET_CLIENT', ids }),
      },
      {
        label: row ? 'Definir como contato' : 'Definir como contatos',
        icon: <Icon name="user" />,
        hidden: !!row && (!row.isClient || locked),
        onClick: () => batch.mutate({ action: 'SET_CONTACT', ids }),
      },
      { label: 'Etiquetar', icon: <Icon name="tag" />, hidden: locked, onClick: () => setTagging(ids) },
      { separator: true },
      {
        label:
          ids.length > 10
            ? 'Mesclar contatos (no máximo 10)'
            : ids.length < 2
              ? 'Mesclar contatos (ao menos 2)'
              : 'Mesclar contatos',
        icon: <Icon name="code-merge" />,
        hidden: !!row,
        disabled: ids.length < 2 || ids.length > 10 || perms.readOnly,
        onClick: () => navigate(`/app/contacts/merge?ids=${ids.join(',')}`),
      },
      { separator: true },
      {
        label: row ? 'Excluir' : 'Excluir selecionados',
        icon: <Icon name="trash-alt" />,
        danger: true,
        hidden: !!row && row.canDelete === false,
        onClick: async () => {
          if (
            await confirm({
              title: row ? `Excluir ${row.name}?` : `Excluir ${contactsCount(ids.length)}?`,
              message: row
                ? 'Se estiver vinculado a processos ativos, o contato não será excluído.'
                : 'Contatos vinculados a processos ativos não serão excluídos e continuarão selecionados.',
              confirmLabel: 'Excluir',
              danger: true,
            })
          )
            batch.mutate({ action: 'DELETE', ids });
        },
      },
    ];
  };

  // Só com a janela de etiquetas aberta; num contato que está nas duas listas, vale o da página.
  const tagsById = new Map((tagging ? [...allResults.rows, ...rows] : []).map((row) => [row.id, row.tags]));
  const contactHref = (r: ContactListItem) => `/app/contacts/${r.id}/${overview ? 'overview' : 'data'}`;
  const closeSearch = () => {
    setSearching(false);
    setQ('');
  };
  const addContact = (
    <Dropdown
      align="end"
      trigger={(p) => (
        <AddActionButton
          text="Adicionar contato"
          disabled={perms.readOnly}
          title={perms.readOnly ? 'Escritório em modo somente leitura' : undefined}
          {...p}
        />
      )}
      items={[
        {
          label: 'Adicionar pessoa',
          icon: <Icon name="user" />,
          onClick: () => navigate('/app/contacts/new?kind=PERSON'),
        },
        {
          label: 'Adicionar empresa',
          icon: <Icon name="building" />,
          onClick: () => navigate('/app/contacts/new?kind=COMPANY'),
        },
        { separator: true },
        {
          label: 'Importar planilha',
          icon: <Icon name="file-upload" />,
          onClick: () => setImportOpen(true),
        },
      ]}
    />
  );
  const none = !query.isLoading && !query.isError && totalAll === 0 && !hasFilters;
  return (
    <ContactsLayout
      title={savedSegment?.name ?? segmentTitle(kind, isClient)}
      onSearch={() => setSearching(true)}
      header={
        (searching || !!q) && (
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <CircleIconButton size="icon-sm" label="Fechar a pesquisa" onClick={closeSearch}>
              <Icon name="arrow-left" />
            </CircleIconButton>
            <SearchBox
              autoFocus={searching}
              className="w-full! max-w-160 min-w-0 flex-1"
              inputLabel="Buscar contatos"
              placeholder="Buscar por nome, apelido, CPF ou CNPJ"
              value={q}
              onChange={(value) => {
                setQ(value);
                setSelected([]);
              }}
            />
          </div>
        )
      }
    >
      <SettingsActions>
        {savedSegment && !perms.readOnly && (
          <RowMenu
            label="Mais ações do segmento"
            items={[
              {
                label: 'Renomear segmento',
                icon: <Icon name="edit" />,
                hidden: !savedSegment.canEdit,
                onClick: () => setNaming({ segment: savedSegment }),
              },
              {
                label: 'Excluir segmento',
                icon: <Icon name="trash-alt" />,
                danger: true,
                hidden: !savedSegment.canDelete,
                onClick: () => void removeSegment(savedSegment),
              },
            ]}
          />
        )}
        <ManageSettings module="contacts" />
        {addContact}
      </SettingsActions>
      {!none && (
        <>
          <FilterPills
            title="Filtros dos contatos"
            groups={filterGroups}
            value={filterValues}
            onApply={setParams}
            fields={[
              // Só em segmentos antigos: sem painel, a pílula aparece para poder ser tirada.
              {
                key: 'mine',
                title: 'Cadastrados por',
                value: mine ? 'mim' : '',
                onClear: () => setParams({ mine: '' }),
              },
            ]}
            className="border-b border-border pb-4 lg:-mx-6 lg:-mt-2 lg:px-6"
          >
            {changed && !perms.readOnly && (
              <>
                {savedSegment?.canEdit && (
                  <Button
                    variant="link"
                    size="sm"
                    className="px-2"
                    disabled={segmentChange.isPending}
                    onClick={() => updateSegment(savedSegment)}
                  >
                    Salvar alterações
                  </Button>
                )}
                <Button variant="link" size="sm" className="px-2" onClick={() => setNaming({})}>
                  {savedSegment ? 'Salvar como novo segmento' : 'Salvar segmento'}
                </Button>
              </>
            )}
          </FilterPills>
          <div className="my-4 flex min-h-8 flex-wrap items-center gap-3">
            <h2 className="m-0 text-lg leading-6 font-semibold" aria-live="polite">
              {query.isLoading || query.isError ? 'Contatos' : contactsCount(total)}
            </h2>
            <Button variant="filter" size="sm" icon={<Icon name="file-excel" />} onClick={exportSheet}>
              Exportar
            </Button>
            <div className="ml-auto">
              <ColumnsMenu columns={overview ? [...CONTACT_COLUMNS, LAST_COLUMN] : CONTACT_COLUMNS} />
            </div>
          </div>
        </>
      )}
      <BulkBar
        count={selected.length}
        onClear={() => setSelected([])}
        total={total}
        onSelectAll={allResults.selectAll}
        selectingAll={allResults.loading}
        disabled={batch.isPending || perms.readOnly || query.isLoading || q !== urlQuery}
        actions={contactActions(selected)}
      />
      {none ? (
        <EmptyState
          illustration="contacts"
          title="Organize seus clientes e contatos"
          description="Cadastre clientes, partes contrárias e parceiros."
          action={
            <div className="row" style={{ justifyContent: 'center' }}>
              <Button icon={<Icon name="plus" />} onClick={() => navigate('/app/contacts/new')}>
                Adicionar contato
              </Button>
              <Button
                variant="outline"
                icon={<Icon name="file-upload" />}
                onClick={() => setImportOpen(true)}
              >
                Importar planilha
              </Button>
            </div>
          }
        />
      ) : (
        <Table<ContactListItem>
          rows={rows}
          rowKey={(r) => r.id}
          getRowLabel={(r) => r.name}
          caption="Contatos do escritório"
          rowAvatar={(r) => <NameAvatar name={r.kind === 'PERSON' ? r.name : null} icon="building" />}
          renderRowLink={(row, children) => (
            <div className="flex min-w-0 items-center gap-2">
              <Link to={contactHref(row)} className="min-w-0">
                {children}
              </Link>
              <PreviewButton name={row.name} onClick={() => setPreview(row)} />
            </div>
          )}
          linkColumnKey="name"
          rowHref={contactHref}
          loading={query.isLoading || q !== urlQuery}
          error={
            query.isError ? <ErrorCard error={query.error} onRetry={() => query.refetch()} /> : undefined
          }
          selectable={!perms.readOnly && q === urlQuery && !query.isLoading}
          selected={selected}
          onSelectedChange={setSelected}
          selectingAllResults={allResults.loading}
          contextMenu={
            !perms.readOnly && q === urlQuery && !query.isLoading
              ? (r) =>
                  batch.isPending
                    ? []
                    : [
                        {
                          label: 'Prévia',
                          icon: <Icon name="preview-panel" />,
                          onClick: () => setPreview(r),
                        },
                        { separator: true },
                        ...contactActions([r.id], r),
                      ]
              : undefined
          }
          onRowClick={(r) => navigate(contactHref(r))}
          sort={overview ? sort : null}
          onSort={overview ? (next) => setParams({ sort: `${next.key}:${next.dir}` }) : undefined}
          columns={hideColumns(
            [
              {
                key: 'name',
                ...head('user', 'Nome'),
                sortable: overview,
                render: (r) => (
                  // Nome e apelido na mesma linha, para a lista ficar compacta.
                  <div className="flex min-w-0 items-baseline gap-2">
                    <span className="list-title truncate">{r.name}</span>
                    {r.nickname && (
                      <span className="truncate text-sm text-muted-foreground">{r.nickname}</span>
                    )}
                  </div>
                ),
              },
              {
                key: 'kind',
                ...head('address-book', 'Tipo'),
                width: 104,
                render: (r) => (r.isClient ? 'Cliente' : 'Contato'),
              },
              {
                key: 'tags',
                ...head('tag', 'Etiquetas'),
                width: '18%',
                hideBelow: 'lg',
                render: (r) => <TagChips tags={r.tags} max={2} />,
              },
              {
                key: 'phone',
                ...head('phone', 'Telefone'),
                width: 148,
                render: (r) => <PhoneCell phone={r.phones[0]} />,
              },
              {
                key: 'email',
                width: '22%',
                ...head('envelope', 'Email'),
                // Sem quebra no meio do endereço (a célula da tabela quebra em qualquer ponto): trunca com
                // reticências e o endereço completo fica na dica, para ler e conferir sem abrir o contato.
                render: (r) => {
                  const address = r.emails[0]?.address;
                  return address ? (
                    <span className="block truncate" title={address}>
                      {address}
                    </span>
                  ) : (
                    '—'
                  );
                },
              },
              ...(overview
                ? [
                    {
                      key: 'last',
                      ...head('clock', 'Última interação'),
                      sortKey: 'lastInteractionAt',
                      width: 172,
                      render: (r: ContactListItem) =>
                        r.lastInteractionAt ? (
                          <span className="whitespace-nowrap" title={dateTime(r.lastInteractionAt)}>
                            {relative(r.lastInteractionAt)}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">Nenhuma</span>
                        ),
                    },
                  ]
                : []),
            ],
            hidden,
          )}
          empty={<EmptyState compact filtered title="Nenhum contato encontrado" />}
        />
      )}
      <Pagination {...pagination} />
      {preview && <ContactPreview contact={preview} onClose={() => setPreview(null)} />}
      {importOpen && <ImportModal onClose={() => setImportOpen(false)} />}
      {tagging && (
        <BulkTagModal
          entity="CONTACT"
          ids={tagging}
          tagsOf={(id) => tagsById.get(id)}
          onClose={() => setTagging(null)}
          onDone={(failed) => setSelected(settleSelection(tagging, failed))}
        />
      )}
      {naming && (
        <SegmentModal
          segment={naming.segment}
          params={params}
          onSaved={(saved) => {
            if (!naming.segment) navigate(savedSegmentHref(saved), { replace: true });
          }}
          onClose={() => setNaming(null)}
        />
      )}
    </ContactsLayout>
  );
}
