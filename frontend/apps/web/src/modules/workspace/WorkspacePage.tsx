import { useRecordSelection } from '@/components/BulkTable';
import { ErrorCard } from '@/components/ErrorCard';
import { useEffect, useRef, useState } from 'react';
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
  FormSection,
  rowActionsClass,
  Pagination,
  Skeleton,
  useToast,
} from '@orvya/ui';
import { useQuickAdd } from '@/app/quickAdd';
import { api, errorMessage } from '@/lib/api';
import { useMembers } from '@/lib/lookups';
import { useMe, usePerms } from '@/lib/auth';
import { ResponsibleAvatar } from '@/modules/activities/ResponsibleAvatar';
import { ActivityList } from '@/modules/activities/ActivityList';
import { ActivityBulkScope } from '@/modules/activities/ActivityBulk';
import { invalidateActivities, useTaskLists, type Activity, type Page } from '@/modules/activities/api';
import { DayOpening } from './DayOpening';
import { DoneScene, FreeScene, ListScene, TrashScene } from './HomeScenes';
import { HomeState } from './HomeState';
import { InviteColleaguesModal } from './InviteColleaguesModal';
import { useDayOpening } from './useDayOpening';
import { WorkspaceOverview } from './WorkspaceOverview';
import { QueuePanel, QueueShortcuts } from './TeamQueues';
import { cn } from '@orvya/ui/lib/utils';
import { listClass, rowClass, rowMainClass, rowMetaClass, titlePlainClass } from './classes';

import { AddButton } from '@/components/AddButton';

/** Dia sem atividades (ou só com canceladas), também no escritório que ainda não tem nenhuma (31/12/2026, pedido do dono). */
const FREE_DAY = {
  scene: <FreeScene />,
  title: 'Tudo em dia por aqui',
  emoji: '☕',
  description: 'Você não tem atividades para hoje.',
};

export default function WorkspacePage() {
  const [params] = useSearchParams();
  // Uma lista de tarefas ou a lixeira aberta pelo endereço aparece mesmo com o bloco das atividades oculto.
  const pinned = !!params.get('list') || params.get('trash') === '1';
  const day = useDayOpening();
  const opening = !pinned && day.closed;
  // O botão da abertura some com ela: o foco segue para a lista.
  const [focusList, setFocusList] = useState(false);
  // Distingue o estado inicial do módulo de um dia sem atividades.
  const any = useQuery({
    queryKey: ['activities', 'workspace', 'any'],
    queryFn: ({ signal }) => api.get<Page<Activity>>('/activities', { limit: 1 }, { signal }),
    enabled: !pinned && !opening,
  });
  const nothing = any.isSuccess && (any.data.total ?? any.data.items.length) === 0;
  return (
    <WorkspaceOverview
      activities={
        opening ? (
          <DayOpening
            onOpen={() => {
              setFocusList(true);
              day.open();
            }}
          />
        ) : (
          <WorkspaceActivities nothing={nothing} focus={focusList} />
        )
      }
      greetingInActivities={opening}
      pinActivities={pinned}
    />
  );
}

/**
 * Bloco das atividades: as de hoje, uma lista de tarefas ou a lixeira. `nothing`: o escritório ainda não tem nenhuma
 * atividade. `focus`: recebe o foco ao aparecer.
 */
function WorkspaceActivities({ nothing, focus }: { nothing: boolean; focus: boolean }) {
  const section = useRef<HTMLElement>(null);
  useEffect(() => {
    if (focus) section.current?.focus({ preventScroll: true });
  }, [focus]);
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

  const [showDone, setShowDone] = useState(false);
  const [showCanceled, setShowCanceled] = useState(false);
  const [invite, setInvite] = useState(false);

  // A lista mostra as atividades de todos os responsáveis (limitadas só pela visibilidade do membro).
  // Fora de uma lista de tarefas, as atividades do dia (data no fuso do usuário) e as abertas atrasadas; os
  // outros dias ficam na Agenda.
  const today = todayIso();
  const filters = listId
    ? { types: 'TASK', taskListId: listId }
    : { from: today, to: today, includeOverdue: true };
  const {
    query: q,
    rows: items,
    total,
    pagination,
  } = usePagedQuery({
    queryKey: ['activities', 'workspace', filters],
    queryFn: (page, signal) => api.get<Page<Activity>>('/activities', { ...filters, ...page }, { signal }),
    enabled: !trash,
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
  // Nada em aberto. As abertas vêm primeiro na API: sem nenhuma na primeira página, não há outra nas seguintes.
  const settled = !open.length && (pagination.page === 1 || !items.length);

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
        <section
          ref={section}
          id="workspace-activities"
          tabIndex={-1}
          aria-label="Atividades"
          className="min-w-0 outline-none"
        >
          {/* Só a lista aberta pela URL (`?list=`) tem título; as atividades do dia, não. */}
          {!trash && listId && (
            <h2 className="m-0 mb-1 text-base leading-10 font-semibold text-foreground">
              {list?.name ?? 'Lista de tarefas'}
            </h2>
          )}
          {trash && <h2 className="m-0 mb-3 font-heading text-base text-foreground">Lixeira</h2>}
          {/* Filas da equipe de que a pessoa participa: atalhos com o que está sem responsável. */}
          {!trash && !listId && <QueueShortcuts />}
          {!trash && queue && q.isSuccess && <QueuePanel list={queue} items={items} />}
          {empty && !trash ? (
            <HomeState
              {...FREE_DAY}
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
              {settled && done.length > 0 && (
                <HomeState
                  scene={<DoneScene />}
                  title={
                    listId ? 'Todas as tarefas desta lista concluídas' : 'Todas as atividades do dia concluídas'
                  }
                  emoji="🎉"
                  description={
                    listId ? 'Bom trabalho!' : 'Bom trabalho! Não há mais nada pendente para hoje.'
                  }
                />
              )}
              {settled && !done.length && listId && (
                <HomeState
                  scene={<ListScene />}
                  title={items.length ? 'Nenhuma tarefa em aberto nesta lista' : 'Nenhuma tarefa nesta lista'}
                />
              )}
              {settled && !done.length && !listId && (
                <HomeState
                  {...FREE_DAY}
                  action={
                    <Button variant="link" onClick={() => navigate('/app/calendar?view=week')}>
                      Ver o calendário da semana
                    </Button>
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
                    onOpenChange={setShowDone}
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
                    onOpenChange={setShowCanceled}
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
        <HomeState scene={<TrashScene />} title="A lixeira está vazia" />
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
