import { useRecordSelection } from '@/components/BulkTable';
import { ErrorCard } from '@/components/ErrorCard';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { date, todayIso } from '@/lib/format';
import { usePagedQuery } from '@/lib/usePagedQuery';
import { ACTIVITY_TYPES, ACTIVITY_TYPE_LABEL } from '@orvya/shared';
import {
  AvatarStack,
  Icon,
  Button,
  Checkbox,
  Dropdown,
  EmptyState,
  FilterButton,
  FormSection,
  rowActionsClass,
  Pagination,
  Skeleton,
  Tooltip,
  useToast,
} from '@orvya/ui';
import { useQuickAdd } from '@/app/quickAdd';
import { api, errorMessage } from '@/lib/api';
import { useMembers } from '@/lib/lookups';
import { useMe, usePerms } from '@/lib/auth';
import { ResponsibleAvatar } from '@/modules/activities/ResponsibleAvatar';
import { ActivityList } from '@/modules/activities/ActivityList';
import { ActivityBulkScope } from '@/modules/activities/ActivityBulk';
import { useActivityFilters } from '@/modules/activities/activityFilters';
import { useCalendarPanel } from '@/modules/calendar/calendarPrefs';
import { invalidateActivities, useTaskLists, type Activity, type Page } from '@/modules/activities/api';
import { InviteColleaguesModal } from './InviteColleaguesModal';
import { ACTIVITY_DISPLAYS, defaultDisplay, type ActivityDisplay } from './homeLayout';
import { useCardPreference } from './useCardPreference';
import { WorkspaceOverview } from './WorkspaceOverview';
import { QueuePanel, QueueShortcuts } from './TeamQueues';
import { cn } from '@orvya/ui/lib/utils';
import { listClass, rowClass, rowMainClass, rowMetaClass, titlePlainClass } from './classes';

import { AddButton } from '@/components/AddButton';

const CalendarPage = lazy(() => import('@/modules/calendar/CalendarPage'));

/** O que o calendário guarda no endereço, tirado na volta às atividades de hoje; os filtros valem nas duas exibições. */
const CALENDAR_PARAMS = ['content', 'view', 'date', 'days', 'from', 'to', 'calendar.page', 'calendar.size'];

export default function WorkspacePage() {
  const [params, setParams] = useSearchParams();
  const me = useMe();
  const [display, setDisplay] = useCardPreference(
    'activities_display',
    ACTIVITY_DISPLAYS,
    defaultDisplay(me.user.id),
    `orvya.workspace.activities:${me.user.id}:${me.tenant?.id ?? ''}`,
  );
  const [, showPanel] = useCalendarPanel();
  const show = (next: ActivityDisplay) => {
    setDisplay(next);
    if (next === 'content') return showPanel(true);
    setParams(
      (current) => {
        const rest = new URLSearchParams(current);
        CALENDAR_PARAMS.forEach((key) => rest.delete(key));
        return rest;
      },
      { replace: true },
    );
  };
  // Uma lista de tarefas ou a lixeira aberta pelo endereço aparece mesmo com o bloco das atividades oculto.
  const pinned = !!params.get('list') || params.get('trash') === '1';
  // Distingue o estado inicial do módulo de um dia sem atividades.
  const any = useQuery({
    queryKey: ['activities', 'workspace', 'any'],
    queryFn: ({ signal }) => api.get<Page<Activity>>('/activities', { limit: 1 }, { signal }),
    enabled: !pinned,
  });
  const nothing = any.isSuccess && (any.data.total ?? any.data.items.length) === 0;
  const calendar = !pinned && !nothing && display === 'content';
  // Com o bloco no começo da página, ao lado da lateral, o título e a barra do calendário vão para o topo: os cartões começam na
  // altura do primeiro bloco da lateral (31/12/2026, pedido do dono).
  const [toolbar, setToolbar] = useState<HTMLElement | null>(null);
  const lifted = calendar && !!toolbar;
  return (
    <WorkspaceOverview
      activities={
        <WorkspaceActivities nothing={nothing} calendar={calendar} toolbar={toolbar} onDisplay={show} />
      }
      pinActivities={pinned}
      display={display}
      onDisplay={show}
      greets={calendar && !params.get('content')}
      title={lifted ? 'Calendário de conteúdo' : undefined}
      onToolbar={setToolbar}
    />
  );
}

/** Bloco das atividades: as de hoje, o calendário de conteúdo, uma lista de tarefas ou a lixeira. */
function WorkspaceActivities({
  nothing,
  calendar,
  toolbar: topToolbar,
  onDisplay,
}: {
  /** O escritório ainda não tem nenhuma atividade. */
  nothing: boolean;
  /** O calendário de conteúdo no lugar das de hoje. */
  calendar: boolean;
  /** Onde a barra do calendário fica, no topo da página, que mostra também o título dele. */
  toolbar: HTMLElement | null;
  onDisplay: (display: ActivityDisplay) => void;
}) {
  const perms = usePerms();
  const navigate = useNavigate();
  const quickAdd = useQuickAdd();
  const lists = useTaskLists();
  const qc = useQueryClient();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const listId = params.get('list') ?? '';
  const trash = params.get('trash') === '1';
  const list = lists.data?.find((l) => l.id === listId) ?? null;
  const queue = list?.isQueue ? list : null;
  /** As exibições e os filtros ficam numa barra igual nas duas; a lista de tarefas e a lixeira não têm. */
  const toolbar = !listId && !trash && !nothing && !calendar;
  // A barra é outra em cada exibição: pelo teclado, o foco continua no botão que a trocou.
  const displayButton = useRef<HTMLButtonElement>(null);
  const byKeyboard = useRef(false);
  useEffect(() => {
    if (calendar) return;
    if (byKeyboard.current) displayButton.current?.focus();
    byKeyboard.current = false;
  }, [calendar]);
  // Título do bloco: o nome da lista aberta pela URL (`?list=`) ou as atividades do dia.
  const title = listId
    ? (list?.name ?? 'Lista de tarefas')
    : calendar
      ? 'Calendário de conteúdo'
      : 'Atividades de hoje';
  const showToday = (keyboard: boolean) => {
    byKeyboard.current = keyboard;
    onDisplay('today');
  };

  const activityFilters = useActivityFilters({
    params,
    defaultStatus: 'ALL',
    onChange: (patch) => {
      setDoneOpen(undefined);
      setCanceledOpen(undefined);
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          for (const [key, value] of Object.entries(patch))
            if (value === null) next.delete(key);
            else next.set(key, value);
          return next;
        },
        { replace: true },
      );
    },
  });
  // Recolhidas, a não ser que sejam a situação filtrada.
  const [doneOpen, setDoneOpen] = useState<boolean>();
  const [canceledOpen, setCanceledOpen] = useState<boolean>();
  const showDone = doneOpen ?? (toolbar && activityFilters.status === 'DONE');
  const showCanceled = canceledOpen ?? (toolbar && activityFilters.status === 'CANCELED');
  const [invite, setInvite] = useState(false);

  // Sem filtro, a lista mostra as atividades de todos os responsáveis (limitadas só pela visibilidade do membro).
  // Fora de uma lista de tarefas, as atividades do dia (data no fuso do usuário) e as abertas atrasadas; os
  // outros dias ficam na Agenda.
  const today = todayIso();
  const filters = listId
    ? { types: 'TASK', taskListId: listId }
    : { ...activityFilters.query, from: today, to: today, includeOverdue: true };
  const {
    query: q,
    rows: items,
    total,
    pagination,
  } = usePagedQuery({
    queryKey: ['activities', 'workspace', filters],
    queryFn: (page, signal) => api.get<Page<Activity>>('/activities', { ...filters, ...page }, { signal }),
    enabled: !trash && !calendar,
  });
  const trashQ = useQuery({
    queryKey: ['activities', 'trash'],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      api.get<Page<Activity & { purgeAt: string }>>('/activities/trash', undefined, { signal }),
    enabled: trash,
  });
  const empty = q.isSuccess && !listId && total === 0 && nothing;
  const open = items.filter((i) => i.status === 'OPEN');
  const done = items.filter((i) => i.status === 'DONE');
  const canceled = items.filter((i) => i.status === 'CANCELED');

  // Seleção em lote: só o que está à vista. As seções recolhidas (concluídas e canceladas) ficam de fora.
  const selectable = [...open, ...(showDone ? done : []), ...(showCanceled ? canceled : [])];

  const refresh = () => invalidateActivities(qc);
  const restore = useMutation({
    mutationFn: (id: string) => api.post(`/activities/${id}/restore`),
    onMutate: () => toast.loading('Restaurando atividade…'),
    onSuccess: (_result, _v, id) => {
      toast.success('A atividade foi restaurada.', { id });
      refresh();
    },
    onError: (e, _v, id) => toast.error(errorMessage(e), { id }),
  });
  const openActivity = (id: string) => {
    const p = new URLSearchParams(params);
    p.set('activity', id);
    setParams(p);
  };

  const creatableTypes = ACTIVITY_TYPES.filter((type) => perms.canCreateActivity(type));
  const addItems = creatableTypes.map((type) => ({
    label: ACTIVITY_TYPE_LABEL[type],
    onClick: () => quickAdd(type, { date: today }),
  }));

  return (
    <>
      {perms.can('admin.access') && !perms.readOnly && (
        <Button variant="link" className="hidden" onClick={() => setInvite(true)}>
          Convidar colaboradores
        </Button>
      )}
      <div className="min-w-0">
        <section id="workspace-activities" tabIndex={-1} aria-label="Atividades" className="min-w-0">
          {!trash && !(calendar && topToolbar) && (
            <h2 className="m-0 mb-1 text-base leading-10 font-semibold text-foreground">{title}</h2>
          )}
          {/* A barra do Calendário de conteúdo, com o que cabe num dia só: sem o painel, o "Hoje" e o período. */}
          {toolbar && (
            <div
              className="mb-2 flex min-w-0 flex-col gap-3 has-[[data-filter-row][data-state=open]]:mb-4"
              role="group"
              aria-label="Controles das atividades"
            >
              <div className="page-toolbar">
                <Tooltip content="Calendário de conteúdo">
                  <Button
                    variant="filter"
                    size="icon-sm"
                    ref={displayButton}
                    aria-label="Calendário de conteúdo"
                    onClick={(event) => {
                      byKeyboard.current = event.detail === 0;
                      onDisplay('content');
                    }}
                  >
                    <Icon name="newspaper" />
                  </Button>
                </Tooltip>
                <FilterButton
                  title="Filtros das atividades"
                  iconOnly
                  fields={activityFilters.fields}
                  onClear={activityFilters.onClear}
                />
                {addItems.length > 0 && (
                  <Dropdown
                    trigger={(tp) => (
                      <Tooltip content="Adicionar atividade">
                        <Button variant="filter" size="icon-sm" aria-label="Adicionar atividade" {...tp}>
                          <Icon name="plus" />
                        </Button>
                      </Tooltip>
                    )}
                    items={addItems}
                  />
                )}
              </div>
            </div>
          )}
          {trash && <h2 className="m-0 mb-3 font-heading text-base text-foreground">Lixeira</h2>}
          {/* Filas da equipe de que a pessoa participa: atalhos com o que está sem responsável. */}
          {!trash && !listId && !calendar && <QueueShortcuts />}
          {!trash && queue && q.isSuccess && <QueuePanel list={queue} items={items} />}
          {calendar ? (
            <Suspense fallback={<Skeleton height={48} count={5} />}>
              <CalendarPage home={{ focus: byKeyboard.current, onToday: showToday, toolbar: topToolbar }} />
            </Suspense>
          ) : empty && !trash ? (
            <EmptyState
              illustration="tasks"
              title="Comece adicionando suas atividades"
              action={
                addItems.length > 0 && (
                  <Dropdown
                    trigger={(props) => <AddButton label="Adicionar atividade" {...props} />}
                    items={addItems}
                  />
                )
              }
            />
          ) : trash && trashQ.isError && !trashQ.data ? (
            <ErrorCard error={trashQ.error} onRetry={() => trashQ.refetch()} />
          ) : trash ? (
            <TrashList
              items={trashQ.data?.items ?? []}
              loading={trashQ.isLoading}
              onRestore={(id) => restore.mutate(id)}
            />
          ) : q.isLoading ? (
            <Skeleton height={48} count={5} />
          ) : q.isError ? (
            <ErrorCard error={q.error} onRetry={() => q.refetch()} />
          ) : (
            <>
              {!items.length && toolbar && activityFilters.custom && (
                <EmptyState compact filtered illustration="tasks" title="Nenhuma atividade encontrada" />
              )}
              {!items.length && !(toolbar && activityFilters.custom) && (
                <EmptyState
                  compact
                  illustration="tasks"
                  title={listId ? 'Nenhuma tarefa nesta lista.' : 'Nenhuma atividade para hoje nem atrasada.'}
                  action={
                    !listId && (
                      <Button variant="link" onClick={() => navigate('/app/calendar?view=week')}>
                        Ver o calendário da semana
                      </Button>
                    )
                  }
                />
              )}
              <ActivityBulkScope items={selectable} selectAll={false}>
                {open.length > 0 && (
                  <ActivityList plain embedded header adaptive items={open} onOpen={openActivity} />
                )}
                {done.length > 0 && (
                  <FormSection
                    collapsible
                    className="mt-6"
                    title={`Concluídas (${done.length})`}
                    open={showDone}
                    onOpenChange={setDoneOpen}
                  >
                    <ActivityList plain embedded header adaptive items={done} onOpen={openActivity} />
                  </FormSection>
                )}
                {canceled.length > 0 && (
                  <FormSection
                    collapsible
                    className="mt-6"
                    title={`Canceladas (${canceled.length})`}
                    open={showCanceled}
                    onOpenChange={setCanceledOpen}
                  >
                    <ActivityList plain embedded header adaptive items={canceled} onOpen={openActivity} />
                  </FormSection>
                )}
              </ActivityBulkScope>
              <Pagination {...pagination} />
            </>
          )}
        </section>
        {invite && <InviteColleaguesModal onClose={() => setInvite(false)} />}
      </div>
    </>
  );
}

function TrashList({
  items,
  loading,
  onRestore,
}: {
  items: (Activity & { purgeAt: string })[];
  loading: boolean;
  onRestore: (id: string) => void;
}) {
  const qc = useQueryClient();
  const perms = usePerms();
  const me = useMe();
  const { name } = useMembers();
  const selection = useRecordSelection({
    rows: items,
    rowKey: (row) => row.id,
    onComplete: () => invalidateActivities(qc),
    actions: perms.readOnly
      ? []
      : [
          {
            label: 'Restaurar atividades',
            one: 'Restaurar atividade',
            run: (row) => api.post(`/activities/${row.id}/restore`),
          },
        ],
  });
  if (loading) return <Skeleton height={48} count={3} />;
  return (
    <div>
      <p className="muted text-sm">
        As atividades ficam aqui por 30 dias e depois são removidas definitivamente.
      </p>
      {!items.length ? (
        <EmptyState compact illustration="tasks" title="A lixeira está vazia." />
      ) : (
        <>
          {selection.bar}
          {!perms.readOnly && <div className="mb-3">{selection.pageCheckbox}</div>}
          <ul className={listClass}>
            {items.map((a) => (
              <li key={a.id} className={rowClass} {...selection.rowProps(a)}>
                {!perms.readOnly && (
                  <Checkbox
                    aria-label={`Selecionar ${a.title}`}
                    checked={selection.selected.includes(a.id)}
                    disabled={selection.busy}
                    onCheckedChange={(checked) => selection.toggle(a, checked === true)}
                  />
                )}
                <AvatarStack>
                  <ResponsibleAvatar activity={a} name={name} meId={me.user.id} />
                </AvatarStack>
                <div className={rowMainClass}>
                  <span className={cn(titlePlainClass, 'activity-title')}>{a.title}</span>
                  <div className={rowMetaClass}>
                    <span>Excluída — remoção definitiva em {date(a.purgeAt)}</span>
                  </div>
                </div>
                {!perms.readOnly && (
                  <div className={rowActionsClass}>
                    <Button
                      variant="link"
                      size="sm"
                      icon={<Icon name="undo-alt" />}
                      aria-label={`Restaurar ${a.title}`}
                      onClick={() => onRestore(a.id)}
                    >
                      Restaurar
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
