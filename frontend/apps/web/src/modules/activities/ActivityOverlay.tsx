import { ErrorCard } from '@/components/ErrorCard';
import { linkClass } from '@/components/RowPeek';
import { createContext, useContext, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ACTIVITY_STATUS_LABEL,
  ACTIVITY_TYPE_LABEL,
  MODALITY_LABEL,
  PRIORITY_LABEL,
  PRIORITY_LEVELS,
  RECURRENCE_LABEL,
  MODALITIES,
  formatCnj,
} from '@orvya/shared';
import { PriorityFlag } from './PriorityFlag';
import {
  Icon,
  type IconName,
  Badge,
  Button,
  DateTimeCalendar,
  Dropdown,
  EmptyState,
  CircleIconButton,
  RowActionButton,
  MiniCalendar,
  PeriodCalendar,
  type CalendarPeriod,
  clickOffset,
  Modal,
  Popover,
  RichTextView,
  Spinner,
  addDaysIso,
  draftRegistry,
  nextWeekdayIso,
  useConfirm,
  useToast,
} from '@orvya/ui';
import { useQuickAdd } from '@/app/quickAdd';
import { api, errorMessage } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { dateTime, todayIso } from '@/lib/format';
import { useMembers, useTeams } from '@/lib/lookups';
import { useLiveEvents } from '@/modules/alerts/live';
import { STATUS_COLOR } from '@/modules/crm/api';
import { StatusLabel } from '@/modules/crm/StageBadge';
import { StageEditor } from '@/modules/crm/StageEditor';
import {
  TYPE_COLOR,
  TYPE_NOUN,
  activitySchedule,
  eventPeriod,
  fieldBadgeClass,
  invalidateActivities,
  reopenConfirm,
  rescheduleActivity,
  responsibleName,
  whenLabel,
  type Activity,
  type ActivityDetail,
} from './api';
import { Card } from '@orvya/ui/shadcn/card';
import { cn } from '@orvya/ui/lib/utils';
import { ActivityAttachments } from './ActivityAttachments';
import {
  completeActivity,
  useCancellationPrompt,
  useCompletionPrompt,
  type CompletionInput,
} from './ActivityCompletion';
import { ActivityDescriptionEditor, useActivityNotes } from './ActivityDescriptionEditor';
import { ActivityResult, authorSignature } from './ActivityResult';
import { ActivityReminderButton } from './ActivityReminderButton';
import { DeadlineRunArrows, DeadlineRunPosition } from './DeadlineRunNav';
import { deadlineRun, runPath, useDeadlineRun } from './deadlineRun';

const toolbarClass =
  'grid w-full grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center sm:justify-end [&>:last-child:nth-child(odd)]:col-span-2';

/** "Atrasada" no desenho do status, com a bolinha vermelha. */
const OverdueBadge = () => <StatusLabel name="Atrasada" color="red" />;

/** Host global: abre a página flutuante quando a URL contém `?activity=<id>` (doc 02 §5). */
export default function ActivityOverlayHost() {
  const loc = useLocation();
  const navigate = useNavigate();
  const toast = useToast();
  // SSE global: atualiza contadores de alertas em tempo real e avisa sobre novos alertas. Os andamentos recebidos
  // (o evento traz `matterId`) e as conversas do WhatsApp (28/12/2026, pedido do dono) ficam só no sino e na página
  // Notificações, sem aviso na tela; a notificação do navegador das conversas não passa por aqui.
  useLiveEvents((type, data) => {
    if (
      type === 'alert.created' &&
      data?.title &&
      !data.matterId &&
      !String(data.link ?? '').startsWith('/app/crm/conversas') &&
      !window.location.pathname.startsWith('/app/alerts')
    )
      toast.info(
        String(data.title),
        data.link ? { label: 'Ver', onClick: () => navigate(String(data.link)) } : undefined,
      );
  });
  const id = new URLSearchParams(loc.search).get('activity');
  const close = () => {
    // O X do painel no modo prazo sai do modo e volta para onde a fila começou. Atividade de fora da fila (a pessoa
    // saiu dela pelo Voltar do navegador) fecha no lugar, e a fila esquecida termina.
    const current = deadlineRun.get();
    if (current) {
      deadlineRun.set(null);
      if (current.items.some((item) => item.id === id)) {
        navigate(current.returnTo, { replace: true });
        return;
      }
    }
    const p = new URLSearchParams(loc.search);
    p.delete('activity');
    const q = p.toString();
    navigate({ pathname: loc.pathname, search: q ? `?${q}` : '' }, { replace: true });
  };
  if (!id) return null;
  return <ActivityPage key={id} id={id} onClose={close} />;
}

/**
 * A atividade inteira: na janela ou, com `inline`, dentro da página (o "Calendário de conteúdo"), sem o botão de fechar e
 * fora do modo prazo. `onClose` também é chamado ao concluir, cancelar ou excluir.
 */
export function ActivityPage({ id, onClose, inline }: { id: string; onClose: () => void; inline?: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const deadlines = useDeadlineRun();
  const runState = inline ? null : deadlines;
  const runIndex = runState ? runState.items.findIndex((item) => item.id === id) : -1;
  const confirm = useConfirm();
  const requestClose = async () => {
    if (await draftRegistry.requestExit(confirm)) onClose();
  };
  const quickAdd = useQuickAdd();
  const me = useMe();
  const { name } = useMembers();
  const q = useQuery({
    queryKey: ['activity', id],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      api.get<ActivityDetail>(`/activities/${id}`, undefined, { signal }),
    retry: false,
  });
  const a = q.data;
  const notes = useActivityNotes(a);

  const refresh = () => invalidateActivities(qc);
  const askCompletion = useCompletionPrompt();
  const askCancellation = useCancellationPrompt();
  const cancelCurrent = async (activity: ActivityDetail) => {
    if (await askCancellation(activity)) closeOrAdvance();
  };
  // Um aviso por ação: "processando" → resultado (mensagens próprias para concluir, reabrir e cancelar).
  const run = useMutation({
    mutationFn: ({ fn }: { fn: () => Promise<unknown>; loading?: string; done?: string }) => fn(),
    onMutate: ({ loading }) => toast.loading(loading ?? 'Atualizando atividade…'),
    onSuccess: (_r, { done }, toastId) => {
      toast.success(done ?? 'Atividade atualizada.', { id: toastId });
      refresh();
    },
    onError: (e, _v, toastId) => toast.error(errorMessage(e), { id: toastId }),
  });
  const quick = (body: Record<string, unknown>) =>
    run.mutate({ fn: () => api.patch(`/activities/${id}/quick`, body) });
  // Local e aviso não estão na edição rápida: vão pela edição completa, só com os campos alterados e a versão exibida.
  const edit = (body: Record<string, unknown>) =>
    run.mutate({
      fn: () => api.put(`/activities/${id}?scope=this`, body, { 'If-Match': String(q.data?.version ?? '') }),
    });
  // No modo prazo, reagendar pela data do painel é o "Reprogramar": grava e passa à próxima.
  const reschedule = (day: string | null, startTime?: string, period?: CalendarPeriod) =>
    void run
      .mutateAsync({
        fn: () => rescheduleActivity(id, day, startTime, period),
        loading: 'Reagendando atividade…',
        done: runIndex >= 0 ? 'Atividade reprogramada.' : undefined,
      })
      .then(
        () => {
          if (runIndex >= 0) advance();
        },
        () => undefined,
      );
  const reopen = (activityId: string) =>
    run.mutate({
      fn: () => api.post(`/activities/${activityId}/reopen`),
      loading: 'Reabrindo atividade…',
      done: 'Atividade reaberta.',
    });
  const complete = (activityId: string, input: CompletionInput, onSuccess?: () => void) =>
    run.mutateAsync(
      {
        fn: () => completeActivity(activityId, input),
        loading: 'Concluindo atividade…',
        done: 'Atividade concluída.',
      },
      { onSuccess },
    );

  // Modo prazo: concluir, reagendar, cancelar ou excluir avançam; na última, a fila termina e o painel fecha.
  const goTo = (index: number) => {
    if (!runState) return;
    const next = { ...runState, index };
    deadlineRun.set(next);
    navigate(runPath(next, index), { replace: true });
  };
  const exitRun = () => {
    const returnTo = runState?.returnTo;
    deadlineRun.set(null);
    if (returnTo) navigate(returnTo, { replace: true });
    else onClose();
  };
  const advance = () => {
    if (!runState) return;
    if (runIndex < runState.items.length - 1) return goTo(runIndex + 1);
    toast.success(
      `Pronto: você passou pelas ${runState.items.length} atividades de ${runState.label.toLowerCase()}.`,
    );
    exitRun();
  };
  /** Fora do modo prazo, fecha o painel; dentro dele, passa à próxima. */
  const closeOrAdvance = () => (runIndex >= 0 ? advance() : onClose());
  const remove = async () => {
    if (!a) return;
    const recurring = !!(a.recurrenceParentId || a.recurrenceRule);
    const ok = await confirm({
      title: 'Deseja excluir esta atividade?',
      message: recurring
        ? 'Somente esta ocorrência será excluída. A atividade ficará na lixeira por 30 dias.'
        : 'A atividade ficará na lixeira por 30 dias e poderá ser restaurada.',
      confirmLabel: 'Excluir mesmo assim',
      danger: true,
    });
    if (!ok) return;
    const toastId = toast.loading(a.type === 'TASK' ? 'Excluindo tarefa…' : 'Excluindo atividade…');
    try {
      await api.del(`/activities/${a.id}`);
      toast.success(a.type === 'TASK' ? 'A tarefa foi excluída.' : 'A atividade foi excluída.', {
        id: toastId,
        action: {
          label: 'Desfazer',
          onClick: () =>
            run.mutate({
              fn: () => api.post(`/activities/${a.id}/restore`),
              loading: 'Restaurando atividade…',
              done: 'A atividade foi restaurada.',
            }),
        },
      });
      refresh();
      closeOrAdvance();
    } catch (e) {
      toast.error(errorMessage(e), { id: toastId });
    }
  };

  const content = () => {
    if (q.isLoading) return <Spinner />;
    if (q.isError) return <ErrorCard error={q.error} onRetry={() => q.refetch()} />;
    if (!a)
      return (
        <EmptyState
          illustration="not-found"
          title="Atividade não encontrada"
          description="Ela pode ter sido excluída ou você não tem acesso a ela."
        />
      );
    const p = a.permissions;
    const dateLabel = whenLabel(a) || 'Sem data';
    const dateBadge = (
      <Badge
        className={cn(fieldBadgeClass, 'max-w-full min-w-0 bg-transparent', a.overdue && 'text-destructive')}
        tone={a.overdue ? 'danger' : 'neutral'}
      >
        <OneLine>{dateLabel}</OneLine>
        <Icon name="calendar-alt" />
      </Badge>
    );
    // Registro: só o texto, a data informada, o responsável e quem inseriu e quando.
    if (a.type === 'RECORD')
      return (
        <>
          <div className="flex max-w-full min-w-0 flex-col gap-3 border-b border-border px-4 pt-2 pb-5 sm:px-6">
            <MetaList>
              <Meta label="Data">{dateBadge}</Meta>
              <Meta label="Responsável">
                <Badge className={cn(fieldBadgeClass, 'max-w-full min-w-0')}>
                  <OneLine>{responsibleName(a, name)}</OneLine>
                </Badge>
              </Meta>
              <Meta label="Registrado por">{name(a.createdById)}</Meta>
              <Meta label="Registrado em">{dateTime(a.createdAt).replace(', ', ' às ')}</Meta>
            </MetaList>
          </div>
          <div className="max-w-full min-w-0 px-4 py-5 sm:px-6">
            <RichTextView html={a.description} />
          </div>
        </>
      );
    // Uma coluna (desde 29/11/2026): os dados em "Rótulo: valor", um por linha, depois as observações e os anexos.
    const matter = a.matter;
    return (
      <div className="flex max-w-full min-w-0 flex-col gap-5 px-4 pt-2 pb-6 sm:px-6 [&>*]:max-w-full [&>*]:min-w-0">
        <MetaList>
          {matter && (
            <Meta label="Processo">
              <Link to={`/app/matters/${matter.id}`} className={cn(linkClass, 'flex min-w-0')}>
                <OneLine>{matter.cnjNumber ? formatCnj(matter.cnjNumber) : matter.title}</OneLine>
              </Link>
            </Meta>
          )}
          {matter?.courtDivision && <Meta label="Juízo">{matter.courtDivision}</Meta>}
          {matter?.cnjNumber && matter.title && <Meta label="Partes">{matter.title}</Meta>}
          {a.consultation && (
            <Meta label="Atendimento">
              <Link to={`/app/consultations/${a.consultation.id}`} className={cn(linkClass, 'flex min-w-0')}>
                <OneLine>{a.consultation.subject}</OneLine>
              </Link>
            </Meta>
          )}
          {a.contact && (
            <Meta label="Contato">
              <Link to={`/app/contacts/${a.contact.id}`} className={cn(linkClass, 'flex min-w-0')}>
                <OneLine>{a.contact.name}</OneLine>
              </Link>
            </Meta>
          )}
          <Meta label="Data">
            {p.canEdit ? <ScheduleButton label={dateLabel} activity={a} onPick={reschedule} /> : dateBadge}
          </Meta>
          <Meta label="Criado por">{name(a.createdById)}</Meta>
          <Meta label="Responsável">
            <ResponsibleEditor
              id={a.responsibleId}
              teamId={a.responsibleTeamId}
              meId={me.user.id}
              label={responsibleName(a, name)}
              disabled={!p.canEdit}
              onChange={quick}
            />
          </Meta>
          <Meta label="Status">
            {a.stage ? (
              <span className="flex min-w-0 items-center gap-x-4 [&>*]:min-w-0 [&>*]:shrink">
                <StageEditor
                  activity={a}
                  stage={a.stage}
                  permissions={p}
                  // No modo prazo, encerrar a atividade pelo status também passa à próxima.
                  onMoved={(to) => {
                    if (runIndex >= 0 && to.status !== 'OPEN') advance();
                  }}
                />
                {a.overdue && <OverdueBadge />}
              </span>
            ) : a.overdue ? (
              <OverdueBadge />
            ) : (
              <StatusLabel name={ACTIVITY_STATUS_LABEL[a.status]} color={STATUS_COLOR[a.status]} />
            )}
          </Meta>
          <Meta label="Prioridade">
            <PriorityEditor
              value={a.priority}
              disabled={!p.canEdit}
              onChange={(priority) => quick({ priority })}
            />
          </Meta>
          {a.participantIds.length > 0 && (
            <Meta label="Envolvidos">{a.participantIds.map((u) => name(u)).join(', ')}</Meta>
          )}
          {(a.type === 'EVENT' || a.type === 'HEARING') && (p.canEdit || a.location || a.modality) && (
            <Meta label="Local">
              <LocalEditor activity={a} disabled={!p.canEdit} onSave={edit} />
            </Meta>
          )}
          {a.meetingUrl && (
            <Meta label="Sala virtual">
              <a href={a.meetingUrl} target="_blank" rel="noopener noreferrer" className="inline-link">
                Acessar sala virtual
              </a>
            </Meta>
          )}
          {/* O mesmo "Avisar com antecedência" do formulário: "1 dia antes", "2 horas antes". */}
          {a.type !== 'TASK' && (p.canEdit || !!a.alertAmount) && (
            <Meta label="Aviso">
              <AlertEditor activity={a} disabled={!p.canEdit} onSave={edit} />
            </Meta>
          )}
        </MetaList>
        <ActivityDescriptionEditor
          notes={notes}
          canEdit={p.canEdit}
          signature={authorSignature(a.descriptionUpdatedById, a.descriptionUpdatedAt, name)}
        />
        <ActivityResult activity={a} block />
        {/* Só os anexos, no mesmo campo do formulário de edição (desde 29/11/2026, no lugar das abas). */}
        <ActivityAttachments
          activityId={a.id}
          attachments={a.attachments ?? []}
          documents={a.documents ?? []}
          canEdit={p.canEdit}
          onUpdated={refresh}
        />
      </div>
    );
  };

  // Ações no rodapé (padrão shadcn): Excluir à esquerda, só com a lixeira em vermelho, secundárias em contorno e Concluir/Reabrir como principal.
  const footer = () => {
    if (q.isLoading || q.isError) return undefined;
    if (!a)
      return (
        <Button variant="outline" onClick={requestClose}>
          Fechar
        </Button>
      );
    const p = a.permissions;
    const deleteButton = (
      <CircleIconButton
        label="Excluir"
        className="-ml-2 justify-self-start self-center text-destructive! sm:mr-auto"
        disabled={!p.canDelete}
        onClick={remove}
      >
        <Icon name="trash-alt" />
      </CircleIconButton>
    );
    if (a.type === 'RECORD')
      return (
        <div role="toolbar" aria-label="Ações do registro" className={toolbarClass}>
          {deleteButton}
        </div>
      );
    // Concluída ou cancelada: a ação é reabrir (a API devolve as duas para OPEN), como na lista de atividades.
    const done = a.status !== 'OPEN';
    const toggleDone = async () => {
      if (done) {
        if (await confirm(reopenConfirm(a))) reopen(a.id);
        return;
      }
      const input = await askCompletion(a, (input) => complete(a.id, input));
      if (input) closeOrAdvance();
    };
    return (
      <div role="toolbar" aria-label="Ações da atividade" className={toolbarClass}>
        {deleteButton}
        {a.status !== 'CANCELED' && (
          <Button
            variant="outline"
            icon={<Icon name="times-circle" />}
            disabled={!p.canComplete || run.isPending}
            onClick={() => void cancelCurrent(a)}
          >{`Cancelar ${TYPE_NOUN[a.type].noun}`}</Button>
        )}
        {/* Observações alteradas: "Salvar" no lugar de "Concluir"; depois de salvar, "Concluir" volta. */}
        {notes.dirty && p.canEdit ? (
          <Button
            variant="default"
            icon={<Icon name="check" />}
            loading={notes.saving}
            onClick={() => void notes.save()}
          >
            Salvar
          </Button>
        ) : (
          <Button
            variant="default"
            icon={<Icon name={done ? 'undo' : 'check'} />}
            disabled={!p.canComplete || run.isPending}
            onClick={() => void toggleDone()}
          >
            {done ? 'Reabrir' : 'Concluir'}
          </Button>
        )}
      </div>
    );
  };

  const inRun = runState !== null && runIndex >= 0;
  const headerActions = inRun ? (
    <DeadlineRunArrows run={runState} index={runIndex} disabled={run.isPending} onGo={goTo} />
  ) : undefined;
  // Processo e atendimento ficam na lista de dados do modal (desde 29/11/2026); no cabeçalho, a recorrência e, no
  // modo prazo, a posição na fila.
  const headerExtra =
    a?.recurrenceRule || inRun ? (
      <div className="flex min-w-0 flex-col gap-1 text-sm text-muted-foreground">
        {inRun && <DeadlineRunPosition run={runState} index={runIndex} />}
        {a?.recurrenceRule && (
          <span className="flex items-center gap-2">
            <Icon
              name="repeat"
              size="xs"
              aria-label={RECURRENCE_LABEL[a.recurrenceRule as keyof typeof RECURRENCE_LABEL]}
            />
          </span>
        )}
      </div>
    ) : undefined;

  const accent = a ? TYPE_COLOR[a.type] : 'var(--primary)';
  const title = a ? (
    <span className={cn('activity-title', a.status === 'DONE' && 'line-through')}>{a.title}</span>
  ) : (
    'Atividade'
  );
  const label = a ? `${ACTIVITY_TYPE_LABEL[a.type]}: ${a.title}` : 'Atividade';
  // Ao lado do título, na janela e na página, com o mesmo desenho (31/12/2026, pedido do dono; antes, "Editar" no rodapé).
  const titleActions = a && (
    // Os botões têm 32 px e a linha do título, 24 na janela e 30 na página: a margem os deixa no centro dela.
    <span className={cn('flex shrink-0 items-center gap-0.5', inline ? '-mt-px' : '-my-1')}>
      {a.type !== 'RECORD' && <ActivityReminderButton activity={a} />}
      <CircleIconButton
        label="Editar"
        disabled={!a.permissions.canEdit}
        onClick={() => quickAdd(a.type, { editId: a.id })}
      >
        <Icon name="pen-to-square" />
      </CircleIconButton>
    </span>
  );
  if (inline)
    return (
      <Card role="region" aria-label={label} data-activity-inline="" className="min-w-0 gap-0 py-0">
        {a && (
          <div className="flex min-w-0 flex-col gap-2 p-4 sm:px-6 sm:pt-5">
            <div className="flex items-start gap-3">
              <h2 className="m-0 min-w-0 text-2xl leading-tight font-semibold [overflow-wrap:anywhere]">
                {title}
              </h2>
              {titleActions}
            </div>
            {headerExtra}
          </div>
        )}
        <InlineContext.Provider value>
          {a ? content() : <div className="p-6">{content()}</div>}
        </InlineContext.Provider>
        {a && <div className="px-4 pb-4 sm:px-6">{footer()}</div>}
      </Card>
    );
  return (
    <Modal
      dividers={false}
      align="top"
      open
      onClose={requestClose}
      title={title}
      titleAction={titleActions}
      headerExtra={headerExtra}
      headerActions={headerActions}
      ariaLabel={label}
      accent={accent}
      unpadded
      footer={footer()}
    >
      {content()}
    </Modal>
  );
}

/** A atividade está dentro da página, e não na janela. */
const InlineContext = createContext(false);

const META_ICON: Record<string, IconName> = {
  Processo: 'folder',
  Juízo: 'landmark',
  Partes: 'users',
  Atendimento: 'user-calendar',
  Contato: 'contact-book',
  Data: 'calendar-alt',
  'Criado por': 'user-edit',
  Responsável: 'user',
  Status: 'spinner',
  Prioridade: 'flag',
  Envolvidos: 'user-plus',
  Local: 'map-marker-alt',
  'Sala virtual': 'video',
  Aviso: 'bell',
  'Registrado por': 'user-edit',
  'Registrado em': 'clock',
};

/** O texto de um dado, numa linha só: o que não cabe termina em "…" e aparece inteiro na dica. */
const OneLine = ({ children }: { children: string }) => (
  <span className="min-w-0 truncate" title={children}>
    {children}
  </span>
);

/** Os dados da atividade: na janela, uma grade compacta; na página, linhas espaçadas (31/12/2026). */
function MetaList({ children }: { children: ReactNode }) {
  const inline = useContext(InlineContext);
  return (
    <dl
      className={cn(
        'm-0',
        inline
          ? // Só a largura do maior item; o texto longo termina em "…" ao chegar ao limite.
            '-mx-2 grid w-fit max-w-2xl! grid-cols-[max-content_minmax(0,max-content)] gap-x-6'
          : 'grid grid-cols-[max-content_minmax(0,1fr)] items-center gap-x-3 gap-y-0.5',
      )}
    >
      {children}
    </dl>
  );
}

/**
 * Um dado da atividade. Na janela, "Rótulo: valor" numa linha de 20 px da grade, com 2 px entre as linhas. Na página, o
 * ícone, o rótulo e, logo ao lado, o valor, todos na mesma coluna. O que se edita abre com o clique na linha inteira, que
 * ganha a moldura no hover: a área do botão do valor cobre a linha, e ele continua um só para o teclado e o leitor de tela.
 */
function Meta({ label, children }: { label: string; children: ReactNode }) {
  const inline = useContext(InlineContext);
  const value =
    'm-0 flex min-h-5 min-w-0 items-center gap-2 text-sm whitespace-nowrap text-foreground [&_button]:h-5 [&_button]:max-w-full';
  if (inline)
    return (
      <div className="relative col-span-2 grid min-h-8 grid-cols-subgrid items-center rounded-lg border border-transparent px-2 py-1 has-[button[aria-expanded=true]]:border-border has-[button[aria-haspopup]]:hover:border-border">
        <dt className="flex shrink-0 items-center gap-3 text-sm font-normal text-foreground">
          <Icon name={META_ICON[label] ?? 'info-circle'} className="shrink-0 text-muted-foreground" />
          {label}
        </dt>
        {/* Sem o calendário e a seta dos campos: a moldura no hover mostra os que se editam. */}
        <dd
          className={cn(
            value,
            'text-foreground/85 [&_.badge-plain>[data-symbol]]:hidden! [&_button.badge-plain]:bg-transparent!',
            // Os 8 px de respiro do botão passam da coluna de cada lado: sem somá-los ao limite, o texto seria cortado antes.
            '[&_button.badge-plain]:max-w-[calc(100%+1rem)]!',
            '[&_button[aria-haspopup]]:after:absolute [&_button[aria-haspopup]]:after:inset-0 [&_button[aria-haspopup]]:after:rounded-lg',
          )}
        >
          {typeof children === 'string' ? <OneLine>{children}</OneLine> : children}
        </dd>
      </div>
    );
  return (
    <div className="contents">
      <dt className="text-sm font-normal text-muted-foreground">{label}:</dt>
      <dd className={value}>{typeof children === 'string' ? <OneLine>{children}</OneLine> : children}</dd>
    </div>
  );
}

export function ScheduleButton({
  activity,
  onPick,
  compact,
  label,
}: {
  activity: Pick<Activity, 'type' | 'allDay' | 'dueDate' | 'startAt'> & { endAt?: string | null };
  /** `day` nulo tira a data da tarefa; `period` vem no evento, com o término e o dia inteiro. */
  onPick: (day: string | null, startTime?: string, period?: CalendarPeriod) => void;
  compact?: boolean;
  label?: string;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [clickAt, setClickAt] = useState<number>();
  const apply = (day: string | null, startTime?: string, period?: CalendarPeriod) => {
    setOpen(false);
    ref.current?.focus({ preventScroll: true });
    onPick(day, startTime, period);
  };
  let calendar: ReactNode;
  if (open) {
    const { day, startTime } = activitySchedule(activity);
    const today = todayIso();
    const shortcuts = [
      { label: 'Amanhã', iso: addDaysIso(today, 1) },
      { label: 'Próxima segunda', iso: nextWeekdayIso(1, today) },
    ];
    calendar =
      activity.type === 'EVENT' && activity.startAt ? (
        <PeriodCalendar
          value={eventPeriod(activity)}
          shortcuts={shortcuts}
          onApply={(period) => apply(period.day, period.allDay ? undefined : period.startTime, period)}
        />
      ) : startTime === undefined ? (
        <MiniCalendar
          editable
          value={day}
          shortcuts={shortcuts}
          onSelect={(next) => apply(next)}
          // Só a tarefa pode ficar sem data.
          onClear={activity.type === 'TASK' && day ? () => apply(null) : undefined}
        />
      ) : (
        <DateTimeCalendar
          value={day}
          shortcuts={shortcuts}
          timeFields={[{ label: 'Hora de início', value: startTime, required: true }]}
          onApply={(date, [time]) => apply(date, time)}
        />
      );
  }
  return (
    <>
      {compact ? (
        <RowActionButton
          ref={ref}
          label="Reagendar"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          <Icon name="calendar-alt" />
        </RowActionButton>
      ) : (
        // Data e hora sem o fundo do selo (10/12/2026), como os outros campos da janela.
        <Badge className={cn(fieldBadgeClass, 'max-w-full min-w-0 bg-transparent')} asChild>
          <button
            ref={ref}
            type="button"
            aria-label={label ? `Reagendar: ${label}` : undefined}
            aria-haspopup="dialog"
            aria-expanded={open}
            onClick={(event) => {
              // Na página, a linha inteira abre o calendário: ele aparece junto do clique.
              if (!open) setClickAt(clickOffset(event, ref.current));
              setOpen((o) => !o);
            }}
          >
            {/* Data e hora, depois o calendário e a seta (desde 29/11/2026). */}
            <OneLine>{label ?? 'Agendar'}</OneLine>
            <Icon name="calendar-alt" />
            <Icon name="angle-down" />
          </button>
        </Badge>
      )}
      <Popover
        variant="calendar"
        anchor={ref}
        open={open}
        onClose={() => setOpen(false)}
        align="end"
        clickAt={clickAt}
        role="dialog"
        label="Reagendar"
        trapFocus
      >
        {calendar}
      </Popover>
    </>
  );
}

/** Gatilho do menu de um campo do painel: o valor atual e a seta. */
const fieldTrigger = (label: string, props: ComponentProps<'button'>) => (
  <Badge className={cn(fieldBadgeClass, 'max-w-full min-w-0')} asChild>
    <button type="button" {...props}>
      <OneLine>{label}</OneLine>
      <Icon name="angle-down" />
    </button>
  </Badge>
);

/** Troca o responsável por um usuário ou por uma equipe. `compact`: botão de ação da lista (só o ícone). */
export function ResponsibleEditor({
  id,
  teamId,
  label,
  meId,
  onChange,
  disabled,
  compact,
}: {
  id: string | null;
  teamId?: string | null;
  label: string;
  meId: string;
  onChange: (patch: { responsibleId: string } | { responsibleTeamId: string }) => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  const members = useMembers();
  const { teams } = useTeams();
  const options = members.members.filter((member) => member.status === 'ACTIVE');
  const teamOptions = teams.filter((team) => team.memberIds.length);
  if (disabled && !compact)
    return (
      <Badge className={cn(fieldBadgeClass, 'max-w-full min-w-0')}>
        <OneLine>{label}</OneLine>
      </Badge>
    );
  return (
    <Dropdown
      trigger={(props) =>
        compact ? (
          <RowActionButton
            {...props}
            label="Alterar responsável"
            aria-label={`Alterar responsável (atual: ${label})`}
            disabled={disabled || members.isLoading}
          >
            <Icon name="user" />
          </RowActionButton>
        ) : (
          fieldTrigger(label, {
            ...props,
            disabled: members.isLoading,
            'aria-label': `Responsável: ${label}`,
          })
        )
      }
      items={[
        ...(teamOptions.length ? [{ group: 'Usuários' }] : []),
        ...(options.length
          ? options.map((member) => ({
              label: `${member.name}${member.userId === meId ? ' (eu)' : ''}${member.userId === id ? ' · atual' : ''}`,
              disabled: member.userId === id,
              onClick: () => onChange({ responsibleId: member.userId }),
            }))
          : [
              {
                label: members.isError
                  ? 'Não foi possível carregar os usuários'
                  : 'Nenhum usuário disponível',
                disabled: true,
              },
            ]),
        ...(teamOptions.length ? [{ group: 'Equipes' }] : []),
        ...teamOptions.map((team) => ({
          label: `${team.name}${team.id === teamId ? ' · atual' : ''}`,
          disabled: team.id === teamId,
          onClick: () => onChange({ responsibleTeamId: team.id }),
        })),
      ]}
    />
  );
}

function PriorityEditor({
  value,
  onChange,
  disabled,
}: {
  value: number;
  onChange: (v: number) => void;
  disabled?: boolean;
}) {
  // Só o nome da prioridade, sem a bandeira (desde 29/11/2026); a bandeira continua nas opções do menu.
  const priority = PRIORITY_LABEL[value] ?? PRIORITY_LABEL[0];
  if (disabled)
    return (
      <Badge className={cn(fieldBadgeClass, 'max-w-full min-w-0')}>
        <OneLine>{priority}</OneLine>
      </Badge>
    );
  return (
    <Dropdown
      trigger={(tp) => fieldTrigger(priority, tp)}
      items={PRIORITY_LEVELS.map((v) => ({
        label: PRIORITY_LABEL[v],
        icon: <PriorityFlag value={v} size="sm" />,
        onClick: () => onChange(v),
        disabled: v === value,
      }))}
    />
  );
}

const alertLabel = (amount: number | null, unit: string | null) =>
  amount
    ? `${amount} ${unit === 'HOURS' ? (amount === 1 ? 'hora' : 'horas') : amount === 1 ? 'dia' : 'dias'} antes`
    : 'Sem aviso';

/** "Avisar com antecedência" do formulário, editado no modal por opções prontas (prazo só em dias). */
function AlertEditor({
  activity: a,
  disabled,
  onSave,
}: {
  activity: ActivityDetail;
  disabled?: boolean;
  onSave: (body: Record<string, unknown>) => void;
}) {
  const label = alertLabel(a.alertAmount, a.alertUnit);
  if (disabled) return <OneLine>{label}</OneLine>;
  const options: [number | null, 'HOURS' | 'DAYS' | null][] =
    a.type === 'DEADLINE'
      ? [
          [null, null],
          [1, 'DAYS'],
          [2, 'DAYS'],
          [3, 'DAYS'],
          [5, 'DAYS'],
          [7, 'DAYS'],
        ]
      : [
          [null, null],
          [1, 'HOURS'],
          [2, 'HOURS'],
          [1, 'DAYS'],
          [2, 'DAYS'],
          [7, 'DAYS'],
        ];
  return (
    <Dropdown
      trigger={(tp) => fieldTrigger(label, { 'aria-label': `Aviso: ${label}`, ...tp })}
      items={options.map(([amount, unit]) => ({
        label: alertLabel(amount, unit),
        disabled: amount === (a.alertAmount ?? null) && (amount === null || unit === a.alertUnit),
        onClick: () => onSave({ alertAmount: amount, alertUnit: unit }),
      }))}
    />
  );
}

/**
 * Local do evento ou da audiência: o clique abre direto a lista das modalidades e a escolhida é gravada na hora (desde
 * 30/11/2026; antes um painel com a lista de seleção e o endereço). O servidor guarda o endereço ou o link da sala, nunca
 * os dois: a troca que apaga um deles pede confirmação.
 */
function LocalEditor({
  activity: a,
  disabled,
  onSave,
}: {
  activity: ActivityDetail;
  disabled?: boolean;
  onSave: (body: Record<string, unknown>) => void;
}) {
  const confirm = useConfirm();
  const label =
    [a.location, a.modality ? MODALITY_LABEL[a.modality as keyof typeof MODALITY_LABEL] : null]
      .filter(Boolean)
      .join(' · ') || 'Não informado';
  if (disabled) return <OneLine>{label}</OneLine>;
  const change = async (modality: (typeof MODALITIES)[number]) => {
    const lost = ['VIRTUAL', 'HIBRIDO'].includes(modality)
      ? a.location && 'O endereço informado será apagado.'
      : a.meetingUrl && 'O link da sala virtual será apagado.';
    if (
      lost &&
      !(await confirm({
        title: `Mudar para ${MODALITY_LABEL[modality]}?`,
        message: lost,
        confirmLabel: 'Mudar',
      }))
    )
      return;
    onSave({ modality });
  };
  return (
    <Dropdown
      trigger={(tp) => fieldTrigger(label, { 'aria-label': `Local: ${label}`, ...tp })}
      items={MODALITIES.map((m) => ({
        label: MODALITY_LABEL[m],
        icon: <Icon name="check" className={m === a.modality ? undefined : 'invisible'} />,
        disabled: m === a.modality,
        onClick: () => void change(m),
      }))}
    />
  );
}
