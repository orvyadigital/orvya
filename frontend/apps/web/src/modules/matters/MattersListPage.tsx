import { collectCursorResults, runIdBatches, settleSelection } from '@/lib/bulkSelection';
import { MatterImportModal } from './MatterImportModal';
import { matterClass, matterForum, matterName, MatterPreview } from './MatterPreview';
import { useAllResultsSelection } from '@/lib/useAllResultsSelection';
import { ErrorCard } from '@/components/ErrorCard';
import { NameHoverActions, PreviewButton } from '@/components/RecordPreview';
import { useSingleFlight } from '@/lib/useSingleFlight';
import { SearchField, COLUMN_WIDTH, CopyButton, ModalActions } from '@orvya/ui';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { usePagedQuery } from '@/lib/usePagedQuery';
import {
  Icon,
  RowMenu,
  Autocomplete,
  Badge,
  BulkBar,
  Button,
  Dropdown,
  EmptyState,
  FilterButton,
  FilterChecklist,
  FilterChoice,
  FilterPeriod,
  type FilterField,
  Pagination,
  Modal,
  PageHeader,
  Select,
  Table,
  useConfirm,
  useToast,
  type AcOption,
  type Column,
  type MenuItem,
} from '@orvya/ui';
import {
  matterFiltersSchema,
  formatCnj,
  INSTANCE_LABEL,
  INSTANCES,
  LAST_MOVEMENT_KIND_LABEL,
  LAST_MOVEMENT_KINDS,
  MATTER_BULK_PROGRESS,
  MATTER_TYPE_LABEL,
  MATTER_TYPES,
  MONITOR_STATUS_LABEL,
  MONITOR_STATUSES,
  type MatterBulkAction,
  type MatterFilters,
} from '@orvya/shared';
import { api, ApiError, errorMessage, reasonMessage } from '@/lib/api';
import { addDaysIso, date, todayIso, plural } from '@/lib/format';
import { suggest, useMembers } from '@/lib/lookups';
import { usePerms } from '@/lib/auth';
import { iconCircleClass, MatterSides, MonitorIcon, useJobPolling } from './components';
import { jobSummary, jobToastId, type JobMessages } from '@/lib/backgroundJobs';
import { DEFAULT_FILTERS, type MatterListItem, type MattersPage } from './types';
import { ListPageActions } from '@/modules/views/ListPageActions';
import { hideColumns } from '@/modules/views/ColumnsMenu';
import { useHiddenColumns } from '@/modules/views/useListViews';
import { cn } from '@orvya/ui/lib/utils';
import { titleCell } from './styles';

import { AddActionButton } from '@/components/AddButton';
import { useTags } from '../tags/api';
import { TagChips, TagLabel } from '../tags/TagChips';
import { BulkTagModal } from '../tags/BulkTagModal';
import { ManageSettings } from '@/modules/admin/ManageSettings';
/** Atalho de período no filtro ("Hoje", "7 dias"…): o mesmo selo dos filtros aplicados (`Chip filter`), clicável; azul no escolhido. */
function PeriodChip({
  pressed,
  onClick,
  children,
}: {
  pressed?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Badge
      asChild
      tone={pressed ? 'info' : 'neutral'}
      className="cursor-pointer tabular-nums [&:is(button,a)]:min-h-[18px]"
    >
      <button type="button" aria-pressed={pressed} onClick={onClick}>
        {children}
      </button>
    </Badge>
  );
}

const STATUS_OPTS = [
  { value: 'ACTIVE', label: 'Ativos' },
  { value: 'CLOSED', label: 'Encerrados' },
  { value: 'ALL', label: 'Todos' },
] as const;

const PRESETS: { key: string; label: string; days: number }[] = [
  { key: 'today', label: 'Hoje', days: 0 },
  { key: '7', label: '7 dias', days: 7 },
  { key: '30', label: '30 dias', days: 30 },
  { key: '60', label: '60 dias', days: 60 },
  { key: '90', label: '90 dias', days: 90 },
];

/** Dias desde o último andamento, pela data civil. */
const idleDays = (iso: string) =>
  Math.round(
    (Date.parse(`${todayIso()}T00:00:00Z`) - Date.parse(`${iso.slice(0, 10)}T00:00:00Z`)) / 86400000,
  );

/** Período dos processos: a data que conta, os atalhos e as datas, aplicados na hora. */
function MovementPeriod({
  value,
  onChange,
}: {
  value: MatterFilters['lastMovement'];
  onChange: (next: MatterFilters['lastMovement']) => void;
}) {
  // Sem datas, só "sem andamento" filtra: até lá, a escolha do tipo de data fica guardada aqui.
  const [kind, setKind] = useState(value?.kind ?? 'LAST_MOVEMENT');
  const from = value?.from ?? null;
  const to = value?.to ?? null;
  const today = todayIso();
  const publish = (next: { kind?: typeof kind; from: string | null; to: string | null }) => {
    const lm = { kind, ...next };
    onChange(lm.from || lm.to || lm.kind === 'NO_MOVEMENT' ? lm : null);
  };
  return (
    <>
      <Select
        aria-label="Tipo de data"
        value={kind}
        options={LAST_MOVEMENT_KINDS.map((k) => ({ value: k, label: LAST_MOVEMENT_KIND_LABEL[k] }))}
        onChange={(e) => {
          const next = e.target.value as typeof kind;
          setKind(next);
          publish({ kind: next, from, to });
        }}
      />
      <div className="flex flex-wrap gap-1" role="group" aria-label="Atalhos de período">
        {PRESETS.map((p) => {
          const start = addDaysIso(today, -p.days);
          return (
            <PeriodChip
              key={p.key}
              pressed={from === start && to === today}
              onClick={() => publish({ from: start, to: today })}
            >
              {p.label}
            </PeriodChip>
          );
        })}
      </div>
      <FilterPeriod label="Período" from={from} to={to} onChange={publish} />
    </>
  );
}

/** "Sem responsável" na lista de responsáveis. */
const NO_RESPONSIBLE = 'NONE';

type BulkModal = null | 'CHANGE_CLIENT' | 'CHANGE_RESPONSIBLE';

const BULK_JOB_KEY = 'matters.bulk';
/** Ação em lote no aviso: "Encerrando 50 processos…" → "50 processos encerrados com sucesso." */
const BULK_RUNNING: Record<MatterBulkAction, [running: (n: string) => string, singular: string]> = {
  CHANGE_CLIENT: [(n) => `Alterando o cliente de ${n}`, 'alterado'],

  CHANGE_RESPONSIBLE: [(n) => `Alterando o responsável de ${n}`, 'alterado'],
  CLOSE: [(n) => `Encerrando ${n}`, 'encerrado'],
  ACTIVATE: [(n) => `Ativando ${n}`, 'ativado'],
  DELETE: [(n) => `Excluindo ${n}`, 'excluído'],
  CREATE_MONITORS: [(n) => `Vinculando ${n} ao tribunal`, 'vinculado ao tribunal'],
  UNLINK: [(n) => `Desvinculando ${n} do tribunal`, 'desvinculado do tribunal'],
  MARK_IMPORTANT: [
    (n) => `Marcando ${n} como ${n.startsWith('1 ') ? 'importante' : 'importantes'}`,
    'marcado como importante',
  ],
  UNMARK_IMPORTANT: [
    (n) => `Desmarcando ${n} como ${n.startsWith('1 ') ? 'importante' : 'importantes'}`,
    'desmarcado como importante',
  ],
};
const bulkJobMessages = (action: MatterBulkAction, count: number): JobMessages => {
  const [running, singular] = BULK_RUNNING[action];
  return {
    running: running(`${count} ${count === 1 ? 'processo' : 'processos'}`),
    done: [`processo ${singular}`, `processos ${MATTER_BULK_PROGRESS[action]}`],
  };
};

/** Colunas que a visão pode esconder (o processo fica sempre). */
const MATTER_COLUMNS = [
  { key: 'action', label: 'Classe / Assunto' },
  { key: 'forum', label: 'Juízo' },
  { key: 'lastMovementAt', label: 'Últ. andamento' },
];

/** Uma linha só, como as partes: o que não cabe na coluna vira "…" (inteiro na dica). */
const oneLine = 'block min-w-0 truncate [contain:inline-size]';

/** Lista de processos (doc 01 §3.8). */
export default function MattersListPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const perms = usePerms();
  const [sp, setSp] = useSearchParams();
  const { members, name: memberName } = useMembers();
  const { hidden } = useHiddenColumns();
  const filters = useMemo<MatterFilters>(() => {
    try {
      const parsed = matterFiltersSchema.safeParse({
        ...DEFAULT_FILTERS,
        ...JSON.parse(sp.get('filters') ?? '{}'),
      });
      if (parsed.success)
        return {
          ...parsed.data,
          clientIds: sp.get('clientId') ? [sp.get('clientId')!] : parsed.data.clientIds,
        };
    } catch {
      /* URL inválida usa os padrões */
    }
    return DEFAULT_FILTERS;
  }, [sp]);
  const setFilters = (next: MatterFilters) =>
    setSp((previous) => {
      const copy = new URLSearchParams(previous);
      copy.delete('matters.page');
      copy.set('filters', JSON.stringify(next));
      copy.delete('clientId');
      return copy;
    });
  const [labels, setLabels] = useState<Record<string, string>>({});
  const [q, setQ] = useState(sp.get('q') ?? '');
  const queryTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const appliedQ = sp.get('q') ?? '';
  useEffect(() => {
    clearTimeout(queryTimer.current);
    setQ(appliedQ);
  }, [appliedQ]);
  useEffect(() => () => clearTimeout(queryTimer.current), []);
  const updateQ = (text: string) => {
    setQ(text);
    clearTimeout(queryTimer.current);
    queryTimer.current = setTimeout(
      () =>
        setSp(
          (previous) => {
            const copy = new URLSearchParams(previous);
            copy.delete('matters.page');
            if (text.trim()) copy.set('q', text.trim());
            else copy.delete('q');
            return copy;
          },
          { replace: true },
        ),
      350,
    );
  };
  const [sortKey, sortDir] = (sp.get('sort') ?? 'lastMovementAt:desc').split(':');
  const sort = {
    key: ['title', 'createdAt', 'distributedAt', 'lastMovementAt', 'updatedAt'].includes(sortKey)
      ? sortKey
      : 'lastMovementAt',
    dir: sortDir === 'asc' ? ('asc' as const) : ('desc' as const),
  };
  const setSort = (next: { key: string; dir: 'asc' | 'desc' }) =>
    setSp((previous) => {
      const copy = new URLSearchParams(previous);
      copy.delete('matters.page');
      copy.set('sort', `${next.key}:${next.dir}`);
      return copy;
    });
  const [selected, setSelected] = useState<string[]>([]);
  useEffect(() => setSelected([]), [JSON.stringify(filters), appliedQ, sort.key, sort.dir]);
  const [bulkModal, setBulkModal] = useState<BulkModal>(null);
  /** Processos da janela aberta (cliente ou responsável): os selecionados ou só o do botão direito. */
  const [bulkIds, setBulkIds] = useState<string[]>([]);
  const [importing, setImporting] = useState(false);
  const [preview, setPreview] = useState<MatterListItem | null>(null);
  const [bulkClient, setBulkClient] = useState<AcOption | null>(null);

  const [bulkResp, setBulkResp] = useState('');
  /** Processos que recebem as etiquetas: os selecionados ou só o do botão direito. */
  const [tagging, setTagging] = useState<string[] | null>(null);
  const tags = useTags();

  const effective = useMemo(() => ({ ...filters, q: appliedQ.trim() || null }), [filters, appliedQ]);
  const {
    query,
    rows: items,
    total,
    data,
    pagination,
  } = usePagedQuery({
    queryKey: ['matters', 'search', effective, sort],
    queryFn: (page, signal) =>
      api.post<MattersPage>(
        '/matters/search',
        {
          ...effective,
          sort: `${sort.key}:${sort.dir}`,
          ...page,
        },
        undefined,
        { signal },
      ),
  });
  const allResults = useAllResultsSelection({
    scope: [effective, sort],
    selected,
    onChange: setSelected,
    loadAll: (signal) =>
      collectCursorResults(
        (cursor) =>
          api.post<MattersPage>(
            '/matters/search',
            // O máximo da API: de página em página da tela, um escritório grande esperaria centenas de pedidos.
            { ...effective, sort: `${sort.key}:${sort.dir}`, cursor, limit: 200 },
            undefined,
            { signal },
          ),
        signal,
      ),
  });
  const grandTotal = data?.grandTotal ?? 0;

  // Lotes que nem chegaram ao servidor: entram no desfecho da ação e continuam selecionados.
  const pendingBulkFailures = useRef<string[]>([]);
  const bulkMessages = useRef<JobMessages | null>(null);
  const bulkTargets = useRef<string[] | null>(null);
  const bulkAction = useRef<MatterBulkAction | null>(null);
  const jobs = useJobPolling(
    (st) => {
      const unsent = pendingBulkFailures.current;
      pendingBulkFailures.current = [];
      // O que a pessoa não vê mais (excluído ou restrito) sai da seleção: tentar de novo daria no mesmo.
      const failedIds = [
        ...unsent,
        ...(st.result?.errors.filter((e) => e.code !== 'NOT_FOUND').map((e) => e.id) ?? []),
      ];
      // Retomado depois de recarregar a página, não se sabe quais eram: ficam só os que falharam.
      const targets = bulkTargets.current;
      bulkTargets.current = null;
      if (st.state !== 'failed') setSelected(targets ? settleSelection(targets, failedIds) : failedIds);
      const messages = bulkMessages.current;
      if (!messages || st.state === 'failed') return;
      if (!unsent.length && !st.result?.failed)
        // Encerrar desliga o monitoramento, e ativar não o religa: quem ativa precisa saber.
        return bulkAction.current === 'ACTIVATE'
          ? {
              ...jobSummary(messages, st),
              description:
                'O monitoramento no tribunal não volta sozinho: use “Vincular ao tribunal” nos processos que quiser acompanhar.',
            }
          : undefined;
      const result = st.result && {
        ...st.result,
        total: st.result.total + unsent.length,
        failed: st.result.failed + unsent.length,
      };
      const summary = jobSummary(messages, { ...st, result });
      return {
        ...summary,
        description: [
          summary.description,
          targets?.length === 1 || !failedIds.length
            ? ''
            : 'Os que falharam permanecem selecionados para tentar novamente.',
        ]
          .filter(Boolean)
          .join(' '),
      };
    },
    { key: BULK_JOB_KEY, invalidate: [['matters']] },
  );

  const bulkFlight = useSingleFlight();
  const runBulk = (action: MatterBulkAction, ids: string[], params: Record<string, unknown> = {}) =>
    bulkFlight(async () => {
      if (perms.readOnly || jobs.running) return;
      if (
        action === 'CLOSE' &&
        !(await confirm({
          title:
            ids.length === 1 ? 'Encerrar este processo?' : `Encerrar ${ids.length} processos selecionados?`,
          message:
            (ids.length === 1 ? '' : 'Somente os processos selecionados serão encerrados. ') +
            'Prazos, audiências e demais atividades abertas continuarão pendentes. O monitoramento no tribunal será desligado e não volta sozinho ' +
            (ids.length === 1 ? 'se ele for ativado de novo.' : 'se eles forem ativados de novo.'),
          confirmLabel: ids.length === 1 ? 'Encerrar processo' : 'Encerrar processos',
        }))
      )
        return;
      const messages = bulkJobMessages(action, ids.length);
      const toastId = jobToastId(BULK_JOB_KEY);
      toast.loading(`${messages.running}…`, { id: toastId });
      try {
        const result = await runIdBatches(
          ids,
          500,
          (batch) => api.post<{ jobId: string }>('/matters/bulk', { action, ids: batch, params }),
          (sent, total) => {
            if (sent < total)
              toast.loading(`${messages.running}… enviando ${sent} de ${total}`, { id: toastId });
          },
        );
        if (!result.results.length) {
          // Recusado pelo servidor, tentar de novo daria no mesmo: vale o motivo, com a lista atualizada.
          if (result.error instanceof ApiError && result.error.status < 500) {
            toast.error(reasonMessage(result.error), { id: toastId });
            void query.refetch();
            return;
          }
          toast.error(
            `Não foi possível enviar ${ids.length === 1 ? 'o processo' : `os ${ids.length} processos`}. Tente novamente.`,
            { id: toastId, retry: () => runBulk(action, ids, params) },
          );
          return;
        }
        pendingBulkFailures.current = result.failed;
        bulkTargets.current = ids;
        bulkMessages.current = messages;
        bulkAction.current = action;
        jobs.start(
          result.results.map((r) => r.jobId),
          messages,
          result.sizes,
        );
        setBulkModal(null);
      } catch (e) {
        toast.error(errorMessage(e), { id: toastId });
      }
    });

  const lm = filters.lastMovement;
  const setFilter = (patch: Partial<MatterFilters>) => setFilters({ ...filters, ...patch });
  /** Escolhe um registro da pesquisa e guarda o nome dele, que não vai para a URL. */
  const pick = (kind: 'client' | 'team', option: AcOption | null, patch: Partial<MatterFilters>) => {
    if (option) setLabels((current) => ({ ...current, [`${kind}:${option.id}`]: option.label }));
    setFilter(patch);
  };
  const clientId = filters.clientIds[0];
  const clientLabel = labels[`client:${clientId}`] ?? 'selecionado';
  const teamLabel = labels[`team:${filters.teamId}`] ?? 'selecionada';
  const filterFields: FilterField[] = [
    {
      key: 'type',
      title: 'Tipo',
      value: filters.type === 'ALL' ? '' : MATTER_TYPE_LABEL[filters.type],
      onClear: () => setFilter({ type: 'ALL' }),
      children: (
        <FilterChoice
          label="Tipo de processo"
          options={[
            { value: 'ALL', label: 'Todos' },
            ...MATTER_TYPES.map((type) => ({ value: type, label: MATTER_TYPE_LABEL[type] })),
          ]}
          value={filters.type}
          onChange={(type) => setFilter({ type: type as MatterFilters['type'] })}
        />
      ),
    },
    {
      key: 'important',
      title: 'Importância',
      value: filters.important ? 'só importantes' : '',
      onClear: () => setFilter({ important: null }),
      children: (
        <FilterChoice
          label="Importância"
          options={[
            { value: '', label: 'Todos' },
            { value: 'true', label: 'Só importantes' },
          ]}
          value={filters.important ? 'true' : ''}
          onChange={(next) => setFilter({ important: next === 'true' || null })}
        />
      ),
    },
    {
      key: 'instance',
      title: 'Grau',
      value: filters.instances.map((i) => INSTANCE_LABEL[i]).join(', '),
      onClear: () => setFilter({ instances: [] }),
      children: (
        <FilterChoice
          label="Grau do processo"
          options={[
            { value: '', label: 'Todos' },
            ...INSTANCES.filter((i) => i !== 'OTHER').map((i) => ({ value: i, label: INSTANCE_LABEL[i] })),
          ]}
          value={filters.instances[0] ?? ''}
          onChange={(next) => setFilter({ instances: next ? [next as (typeof INSTANCES)[number]] : [] })}
        />
      ),
    },
    {
      key: 'period',
      title: 'Período',
      value: lm
        ? `${LAST_MOVEMENT_KIND_LABEL[lm.kind]}${lm.from || lm.to ? ` ${lm.from ? date(lm.from) : '…'} a ${lm.to ? date(lm.to) : '…'}` : ''}`
        : '',
      onClear: () => setFilter({ lastMovement: null }),
      children: <MovementPeriod value={lm} onChange={(next) => setFilter({ lastMovement: next })} />,
    },
    {
      key: 'responsible',
      title: 'Responsável',
      value: filters.unassigned ? 'sem responsável' : filters.responsibleIds.map(memberName).join(', '),
      onClear: () => setFilter({ responsibleIds: [], unassigned: null }),
      children: (
        <FilterChoice
          label="Responsável"
          options={[
            { value: '', label: 'Todos' },
            { value: NO_RESPONSIBLE, label: 'Sem responsável' },
            ...members.filter((m) => m.status === 'ACTIVE').map((m) => ({ value: m.userId, label: m.name })),
          ]}
          value={filters.unassigned ? NO_RESPONSIBLE : (filters.responsibleIds[0] ?? '')}
          onChange={(next) =>
            setFilter({
              unassigned: next === NO_RESPONSIBLE || null,
              responsibleIds: next && next !== NO_RESPONSIBLE ? [next] : [],
            })
          }
        />
      ),
    },
    {
      key: 'client',
      title: 'Cliente',
      value: clientId ? clientLabel : '',
      onClear: () => setFilter({ clientIds: [] }),
      children: (
        <Autocomplete
          aria-label="Cliente"
          placeholder="Digite o nome do cliente"
          value={clientId ? { id: clientId, label: clientLabel } : null}
          load={suggest('contact')}
          onChange={(o) => pick('client', o, { clientIds: o ? [o.id] : [] })}
        />
      ),
    },
    {
      key: 'team',
      title: 'Equipe',
      value: filters.teamId ? teamLabel : '',
      onClear: () => setFilter({ teamId: null }),
      children: (
        <Autocomplete
          aria-label="Equipe"
          placeholder="Digite o nome da equipe"
          value={filters.teamId ? { id: filters.teamId, label: teamLabel } : null}
          load={suggest('team')}
          onChange={(o) => pick('team', o, { teamId: o?.id ?? null })}
        />
      ),
    },
    {
      key: 'monitor',
      title: 'Vínculo com o tribunal',
      value: filters.monitorStatus.map((m) => MONITOR_STATUS_LABEL[m]).join(', '),
      onClear: () => setFilter({ monitorStatus: [] }),
      children: (
        <FilterChecklist
          label="Vínculo com o tribunal"
          options={MONITOR_STATUSES.map((m) => ({ value: m, label: MONITOR_STATUS_LABEL[m] }))}
          value={filters.monitorStatus}
          onChange={(next) => setFilter({ monitorStatus: next as MatterFilters['monitorStatus'] })}
        />
      ),
    },
    {
      key: 'tags',
      title: 'Etiquetas',
      value: filters.tagIds
        .map((id) => tags.data?.find((tag) => tag.id === id)?.name ?? 'etiqueta removida')
        .join(', '),
      onClear: () => setFilter({ tagIds: [] }),
      children: tags.data?.length ? (
        <FilterChecklist
          label="Etiquetas"
          options={tags.data.map((tag) => ({
            value: tag.id,
            label: tag.name,
            content: <TagLabel tag={tag} />,
          }))}
          value={filters.tagIds}
          onChange={(next) => setFilter({ tagIds: next })}
        />
      ) : undefined,
    },
  ];

  // Número e partes na primeira coluna; classe e assunto em duas linhas, juízo e último andamento.
  const columns: Column<MatterListItem>[] = [
    {
      key: 'title',
      header: 'Processo',
      sortable: true,
      width: COLUMN_WIDTH.primary,
      render: (m) => {
        return (
          <span className={`${titleCell} leading-snug`}>
            <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
              {/* Link de verdade: abre em outra aba com o botão do meio ou Ctrl+clique. Número do processo em 400, com o
                  vínculo com o tribunal sempre à vista e, no hover, o copiar e a prévia, os três na mesma pílula. */}
              <span className="inline-flex flex-wrap items-center gap-1.5">
                <Link
                  to={`/app/matters/${m.id}`}
                  className="list-title whitespace-nowrap tabular-nums no-underline underline-offset-2 hover:underline"
                >
                  {matterName(m)}
                </Link>
                <span className="inline-flex cursor-default" onClick={(event) => event.stopPropagation()}>
                  <MonitorIcon
                    monitored={m.isMonitored}
                    status={m.monitorStatus}
                    className={iconCircleClass}
                  />
                </span>
                {m.cnjNumber && (
                  <NameHoverActions>
                    <CopyButton
                      circle
                      text={formatCnj(m.cnjNumber)}
                      label="Copiar número do processo"
                      message="Número do processo copiado."
                      className="-my-1.5"
                    />
                  </NameHoverActions>
                )}
                <PreviewButton name={matterName(m)} onClick={() => setPreview(m)} />
              </span>
              {m.status === 'CLOSED' && <Badge status>Encerrado</Badge>}
            </span>
            <span className="text-sm text-muted-foreground">
              <MatterSides title={m.title} />
            </span>
            {/* Etiquetas abaixo das partes, sem coluna própria. */}
            {!!m.tags?.length && (
              <span className="mt-1 flex">
                <TagChips tags={m.tags} max={3} />
              </span>
            )}
          </span>
        );
      },
    },
    {
      key: 'action',
      header: 'Classe / Assunto',
      render: (m) => {
        const action = matterClass(m);
        return (
          <span className={`${titleCell} leading-snug`}>
            <span className={oneLine} title={action}>
              {action}
            </span>
            {m.subject && (
              <span className={cn(oneLine, 'text-sm text-muted-foreground')} title={m.subject}>
                {m.subject}
              </span>
            )}
          </span>
        );
      },
    },
    {
      key: 'forum',
      header: 'Juízo',
      width: COLUMN_WIDTH.secondary,
      render: (m) => {
        const forum = matterForum(m);
        return forum ? (
          <span className={oneLine} title={forum}>
            {forum}
          </span>
        ) : (
          '—'
        );
      },
    },
    {
      key: 'lastMovementAt',
      header: 'Últ. andamento',
      sortable: true,
      width: COLUMN_WIDTH.date,
      render: (m) => {
        // A área de trabalho já conta os processos parados (30d/60d), mas a lista só mostrava a data: com 30 dias
        // ou mais sem andamento, o selo diz o tempo parado sem precisar abrir cada processo.
        const idle = m.status === 'ACTIVE' && m.lastMovementAt ? idleDays(m.lastMovementAt) : 0;
        return (
          <span className="flex flex-col items-start gap-1">
            <span className="tabular-nums">{m.lastMovementAt ? date(m.lastMovementAt) : '—'}</span>
            {idle >= 30 && (
              <Badge status tone="warning">
                Parado há {idle} dias
              </Badge>
            )}
          </span>
        );
      },
    },
  ];

  const addMenu = [
    {
      label: 'Busca de processos automática',
      onClick: () => navigate('/app/lawsuit-search/new'),
      hidden: !perms.feature('lawsuitSearch'),
    },
    { label: 'Processo', onClick: () => navigate('/app/matters/new') },
    { label: 'Importar planilha', onClick: () => setImporting(true), hidden: perms.readOnly },
  ];

  /** Ações em lote; com `row` (botão direito), só as que cabem naquele processo e só nele. */
  const matterActions = (ids: string[], row?: MatterListItem): MenuItem[] => [
    {
      label: row ? 'Alterar cliente' : 'Alterar clientes',
      onClick: () => {
        setBulkClient(null);
        setBulkIds(ids);
        setBulkModal('CHANGE_CLIENT');
      },
    },
    {
      label: row ? 'Alterar responsável' : 'Alterar responsáveis',
      onClick: () => {
        setBulkResp('');
        setBulkIds(ids);
        setBulkModal('CHANGE_RESPONSIBLE');
      },
    },
    { separator: true },
    {
      label: 'Marcar como importante',
      icon: <Icon name="exclamation" />,
      hidden: row?.isImportant,
      onClick: () => runBulk('MARK_IMPORTANT', ids),
    },
    {
      label: 'Remover marca de importante',
      // O pacote não tem o "!" cortado nem a barra sozinha: o mesmo "!" com o traço do "−" (minus) girado por cima.
      icon: (
        <span
          className="relative inline-flex size-4.5 shrink-0 items-center justify-center"
          aria-hidden="true"
        >
          <Icon name="exclamation" size="100%" />
          <Icon name="minus" size="100%" className="pointer-events-none absolute inset-0 -rotate-45" />
        </span>
      ),
      hidden: !!row && !row.isImportant,
      onClick: () => runBulk('UNMARK_IMPORTANT', ids),
    },
    { label: 'Etiquetar', icon: <Icon name="tag" />, onClick: () => setTagging(ids) },
    { label: 'Encerrar', hidden: row?.status === 'CLOSED', onClick: () => runBulk('CLOSE', ids) },
    { label: 'Ativar', hidden: row?.status === 'ACTIVE', onClick: () => runBulk('ACTIVATE', ids) },
    {
      label: 'Vincular ao tribunal',
      hidden: !!row && (!row.cnjNumber || row.isMonitored),
      onClick: async () =>
        (await confirm({
          title: 'Vincular ao tribunal?',
          message: row
            ? 'O processo ocupará uma vaga de monitoramento.'
            : `Cada número CNJ distinto ocupará uma vaga de monitoramento (${plural(ids.length, 'selecionado', 'selecionados')}).`,
          confirmLabel: 'Confirmar',
        })) && runBulk('CREATE_MONITORS', ids),
    },
    {
      label: 'Desvincular do tribunal',
      hidden: !!row && !row.isMonitored && !row.monitorStatus,
      onClick: async () =>
        (await confirm({
          title: `Desvincular ${ids.length === 1 ? 'este processo' : `${ids.length} processos`} do tribunal?`,
          message:
            'O acompanhamento automático será interrompido, também nas instâncias vinculadas. Os andamentos já importados e as atividades cadastradas serão preservados. Para vincular de novo, é preciso haver vaga de monitoramento.',
          confirmLabel: 'Desvincular do tribunal',
        })) && runBulk('UNLINK', ids),
    },
    { separator: true },
    {
      label: 'Excluir',
      danger: true,
      onClick: async () =>
        (await confirm({
          title: `Deseja excluir ${plural(ids.length, 'processo', 'processos')}?`,
          message:
            'Os processos vão para a lixeira, onde ficam por 30 dias, com partes, andamentos, prazos, audiências, honorários a faturar e despesas sem fatura. Contatos, atendimentos, tarefas, eventos, documentos e processos apensados são mantidos, sem o vínculo. Restaurar pela lixeira refaz os vínculos; o monitoramento precisa ser ligado de novo.',
          warning:
            'Processos com lançamento no Financeiro, ou com honorário ou despesa já faturados, não serão excluídos.',
          confirmLabel: 'Excluir mesmo assim',
          danger: true,
        })) && runBulk('DELETE', ids),
    },
  ];

  const filtering =
    filterFields.some((field) => field.value) || !!appliedQ.trim() || filters.status !== 'ACTIVE';
  // A situação aparece só no seletor ao lado da pesquisa, fora da linha de filtros e da contagem do "Filtrar".
  const statusLabel = STATUS_OPTS.find((o) => o.value === filters.status)?.label;
  // A pesquisa digitada ainda não chegou à URL: a lista na tela é a anterior.
  const loading = query.isLoading || q.trim() !== appliedQ;
  // As linhas da página prevalecem sobre as guardadas pelo "selecionar todos".
  const tagsById = new Map(
    tagging ? [...allResults.rows, ...items].map((row) => [row.id, row.tags] as const) : [],
  );
  const moduleEmpty = !query.isLoading && !query.isError && grandTotal === 0;

  return (
    <>
      <PageHeader title="Processos" actions={<ManageSettings module="matters" />} />

      {moduleEmpty && !filtering ? (
        <EmptyState
          illustration="matters"
          title="Gerencie e organize seus processos no Orvya"
          description="Busque nos tribunais ou adicione manualmente."
          action={
            <Dropdown
              trigger={(p) => (
                <Button icon={<Icon name="plus" />} iconRight={<Icon name="angle-down" />} {...p}>
                  Adicionar processo
                </Button>
              )}
              items={addMenu}
            />
          }
        />
      ) : (
        <>
          <SearchField
            inputLabel="Pesquisar processos"
            onClear={() => updateQ('')}
            value={q}
            onChange={(value) => updateQ(value)}
            filters={
              // Os demais filtros na linha que o "Filtrar" abre, antes da pesquisa, como nas outras listagens.
              <FilterButton
                title="Filtros dos processos"
                fields={filterFields}
                onClear={() => setFilters({ ...DEFAULT_FILTERS, status: filters.status })}
              />
            }
            trailing={
              <>
                {/* A situação tem botão próprio, à direita da pesquisa: troca na hora, sem abrir o painel. */}
                <Dropdown
                  trigger={(p) => (
                    <Button
                      variant="outline"
                      iconRight={<Icon name="angle-down" />}
                      aria-label="Situação dos processos"
                      {...p}
                    >
                      {statusLabel ?? 'Situação'}
                    </Button>
                  )}
                  items={STATUS_OPTS.map((o) => ({
                    label: o.label,
                    icon: (
                      <Icon name="check" className={o.value === filters.status ? undefined : 'invisible'} />
                    ),
                    onClick: () => {
                      setFilters({ ...filters, status: o.value });
                      setSelected([]);
                    },
                  }))}
                />
                <ListPageActions
                  // "+" primeiro no grupo da direita, na linha da pesquisa (16/12/2026; antes, no cabeçalho da página).
                  primaryAction={
                    <Dropdown
                      align="end"
                      trigger={(p) => <AddActionButton text="Adicionar" label="Adicionar processo" {...p} />}
                      items={addMenu}
                    />
                  }
                  extraActions={
                    <RowMenu
                      label="Mais ações dos processos"
                      items={[
                        {
                          label: 'Lixeira',
                          icon: <Icon name="trash-alt" />,
                          onClick: () => navigate('/app/trash?type=MATTER'),
                        },
                      ]}
                    />
                  }
                  columns={MATTER_COLUMNS}
                />
              </>
            }
          />

          {/* Contador só com busca/filtro ativo; o espaçamento acima da tabela se mantém. */}
          <div
            className={
              filtering ? 'mt-5 mb-3 flex flex-wrap items-center gap-2 text-sm text-muted-foreground' : 'mt-5'
            }
          >
            {filtering && (
              <>
                <Icon name="list-ul" size="sm" aria-hidden />
                <span>
                  {total} de {grandTotal} processos
                </span>
              </>
            )}
          </div>

          <BulkBar
            count={selected.length}
            onClear={() => setSelected([])}
            total={total}
            onSelectAll={allResults.selectAll}
            selectingAll={allResults.loading}
            disabled={!!jobs.running || perms.readOnly || loading}
            actions={matterActions(selected)}
          />

          {/* Checkbox com o mesmo recuo da borda das demais listas (como Contatos), pelo padrão da tabela compartilhada. */}
          <div>
            <Table
              caption="Processos"
              columns={hideColumns(columns, hidden)}
              rows={items}
              rowKey={(m) => m.id}
              loading={loading}
              error={
                query.isError ? <ErrorCard error={query.error} onRetry={() => query.refetch()} /> : undefined
              }
              selectable={!perms.readOnly && !loading}
              selected={selected}
              onSelectedChange={setSelected}
              selectingAllResults={allResults.loading}
              contextMenu={
                !perms.readOnly && !loading
                  ? (m) =>
                      jobs.running
                        ? []
                        : [
                            {
                              label: 'Prévia',
                              icon: <Icon name="preview-panel" />,
                              onClick: () => setPreview(m),
                            },
                            { separator: true },
                            ...matterActions([m.id], m),
                          ]
                  : undefined
              }
              onRowClick={(m) => navigate(`/app/matters/${m.id}`)}
              sort={sort}
              onSort={setSort}
              getRowLabel={(m) => m.title}
              empty={<EmptyState compact filtered title="Nenhum processo encontrado" />}
            />
          </div>
          <Pagination {...pagination} />
        </>
      )}

      <Modal
        open={!!bulkModal}
        onClose={() => setBulkModal(null)}
        title={bulkModal === 'CHANGE_CLIENT' ? 'Alterar clientes' : 'Alterar responsáveis'}
        smallTitle
        size="medium"
        footer={
          <ModalActions
            onCancel={() => setBulkModal(null)}
            confirmLabel="Aplicar"
            onConfirm={() => {
              if (bulkModal === 'CHANGE_CLIENT')
                return bulkClient
                  ? runBulk('CHANGE_CLIENT', bulkIds, { clientId: bulkClient.id })
                  : toast.error('Selecione o cliente');
              if (bulkModal === 'CHANGE_RESPONSIBLE')
                return bulkResp
                  ? runBulk('CHANGE_RESPONSIBLE', bulkIds, { responsibleId: bulkResp })
                  : toast.error('Selecione o responsável');
            }}
          />
        }
      >
        <p className="muted">{plural(bulkIds.length, 'processo selecionado', 'processos selecionados')}.</p>
        {bulkModal === 'CHANGE_CLIENT' && (
          <>
            <Autocomplete
              aria-label="Novo cliente principal"
              placeholder="Digite o nome do cliente"
              value={bulkClient}
              onChange={setBulkClient}
              load={suggest('contact')}
            />
            <p className="muted">
              Ele entra no lugar do cliente principal. Os outros clientes do processo não mudam.
            </p>
          </>
        )}
        {bulkModal === 'CHANGE_RESPONSIBLE' && (
          <Select
            aria-label="Responsável"
            value={bulkResp}
            placeholder="Selecione"
            options={members
              .filter((m) => m.status === 'ACTIVE')
              .map((m) => ({ value: m.userId, label: m.name }))}
            onChange={(e) => setBulkResp(e.target.value)}
          />
        )}
      </Modal>
      {tagging && (
        <BulkTagModal
          entity="MATTER"
          ids={tagging}
          tagsOf={(id) => tagsById.get(id)}
          onClose={() => setTagging(null)}
          onDone={(failed) => setSelected(settleSelection(tagging, failed))}
        />
      )}
      {preview && <MatterPreview matter={preview} onClose={() => setPreview(null)} />}
      {importing && <MatterImportModal onClose={() => setImporting(false)} />}
    </>
  );
}
