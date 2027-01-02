import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { OrvyaDocumentRef } from '@/components/OrvyaDocumentPicker';
import type { ActivityStatus, ActivityType } from '@orvya/shared';
import type { CalendarPeriod } from '@orvya/ui';
import { api } from '@/lib/api';
import { brasiliaDateTime, brasiliaDayStart } from '@/lib/brasilia';
import type { Stage } from '@/modules/crm/api';
import { combineDateTime, date, splitDateTime, time } from '@/lib/format';

// Tipos e utilitários compartilhados pelos módulos de atividades (Área de trabalho, agenda, overlay).
export interface Activity {
  id: string;
  type: ActivityType;
  title: string;
  titleItemId: string | null;
  description: string | null;
  status: ActivityStatus;
  priority: number;
  startAt: string | null;
  endAt: string | null;
  allDay: boolean;
  dueDate: string | null;
  location: string | null;
  modality: string | null;
  meetingUrl: string | null;
  alertAmount: number | null;
  alertUnit: 'HOURS' | 'DAYS' | null;
  externalEmails: string[];
  /** Responsável: um usuário OU uma equipe. */
  responsibleId: string | null;
  responsibleTeamId: string | null;
  responsibleTeam: { id: string; name: string } | null;
  createdById: string;
  participantIds: string[];
  taskListId: string | null;
  matterId: string | null;
  consultationId: string | null;
  /** Ausente numa API anterior. */
  contactId?: string | null;
  recurrenceRule: string | null;
  recurrenceUntil: string | null;
  recurrenceParentId: string | null;
  completedAt: string | null;
  completedById?: string | null;
  completionResult?: string | null;
  /** Quem alterou as observações por último, e quando. */
  descriptionUpdatedAt?: string | null;
  descriptionUpdatedById?: string | null;
  version: number;
  /** Status do quadro do CRM; nulo é o padrão da situação. */
  stageId?: string | null;
  createdAt: string;
  updatedAt: string;
  overdue: boolean;
  matter: {
    id: string;
    title: string;
    type: 'LAWSUIT' | 'CASE';
    cnjNumber: string | null;
    /** Juízo (vara, órgão julgador). */
    courtDivision?: string | null;
  } | null;
  consultation: { id: string; subject: string } | null;
  /** Contato ligado direto à atividade; nulo também quando ele está na lixeira. */
  contact?: { id: string; name: string } | null;
  permissions?: Perms;
}

/** Nome do responsável: o nome da equipe (sem o prefixo "Equipe") ou o do usuário. */
export const responsibleName = (
  a: Pick<Activity, 'responsibleId' | 'responsibleTeam'>,
  memberName: (id?: string | null) => string,
) => (a.responsibleTeam ? a.responsibleTeam.name : memberName(a.responsibleId));

export interface Perms {
  canEdit: boolean;
  canDelete: boolean;
  canComplete: boolean;
}

export interface ActivityAttachment {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
}

export interface ActivityDetail extends Activity {
  matter:
    | (NonNullable<Activity['matter']> & {
        parties: {
          contactName: string;
          roleName: string | null;
          /** Polo gravado na parte; ausente, vale o da qualificação. */
          pole?: 'ACTIVE' | 'PASSIVE' | 'THIRD' | null;
        }[];
      })
    | null;
  attachments: ActivityAttachment[];
  /** Documentos do Orvya anexados sem novo envio (só os que quem pede vê). */
  documents?: OrvyaDocumentRef[];
  breadcrumbs: { id: string; title: string; type: string }[];
  permissions: Perms;
  seriesId: string | null;
  /** Fase no quadro do CRM: o status que a pessoa vê e troca (o registro não tem). */
  stage?: Stage | null;
  /** De quem é a lista da tarefa (a de outra pessoa não vem em `/task-lists`); `queueName` só na fila da equipe. */
  taskList?: { id: string; ownerId: string; queueName: string | null } | null;
  /** Só na resposta de "Esta e as próximas"; `kept` são as que ficaram como estavam. */
  following?: { changed: number; removed: number; created: number; kept: number };
}

export interface TaskList {
  id: string;
  name: string;
  isDefault: boolean;
  sortOrder: number;
  openCount: number;
  /** Fila da equipe: compartilhada com os membros da equipe; as tarefas ficam sem responsável até alguém pegar. */
  teamId?: string | null;
  isQueue?: boolean;
  teamName?: string | null;
  unassignedCount?: number;
  /** Quem gerencia a fila (distribui e renomeia): administrador, coordenador ou quem a criou. */
  canManage?: boolean;
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
  total?: number;
}

export { TYPE_COLOR } from '@/lib/activityAppearance';

/** Artigo + nome em minúsculas: "a tarefa", "o evento"... (diálogos). */
export const TYPE_NOUN: Record<
  ActivityType,
  { art: string; noun: string; addTitle: string; editTitle: string }
> = {
  TASK: { art: 'a', noun: 'tarefa', addTitle: 'Adicionar tarefa', editTitle: 'Editar tarefa' },
  EVENT: { art: 'o', noun: 'evento', addTitle: 'Adicionar evento', editTitle: 'Editar evento' },
  DEADLINE: { art: 'o', noun: 'prazo', addTitle: 'Adicionar prazo', editTitle: 'Editar prazo' },
  HEARING: { art: 'a', noun: 'audiência', addTitle: 'Adicionar audiência', editTitle: 'Editar audiência' },
  RECORD: { art: 'o', noun: 'registro', addTitle: 'Adicionar registro', editTitle: 'Editar registro' },
};

/** Diálogo simples de confirmação antes de reabrir uma atividade concluída (lista, detalhe e subtarefas). */
export function reopenConfirm(a: Pick<Activity, 'type' | 'title'>) {
  const noun = TYPE_NOUN[a.type];
  return {
    title: `Deseja reabrir ${noun.art === 'a' ? 'esta' : 'este'} ${noun.noun}?`,
    message: `"${a.title}" voltará para as atividades em aberto.`,
    confirmLabel: 'Reabrir',
  };
}

/** Invalida tudo que depende de atividades (listas, agenda, widgets, detalhe). */
export function invalidateActivities(qc: QueryClient) {
  for (const k of [
    ['activities'],
    ['activity'],
    ['crm', 'board'],
    ['alerts'],
    ['workspace'],
    ['matters'],
    ['contacts'],
    ['dashboards', 'my-activities'],
    ['task-lists'],
    ['comments-recent'],
  ])
    qc.invalidateQueries({ queryKey: k });
}

export function useInvalidateActivities() {
  const qc = useQueryClient();
  return () => invalidateActivities(qc);
}

export function useTaskLists() {
  return useQuery({
    queryKey: ['task-lists'],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      api.get<TaskList[]>('/task-lists', undefined, { signal }),
    staleTime: 60_000,
  });
}

export function hasScheduledTime(a: Pick<Activity, 'type' | 'allDay'>) {
  return (a.type === 'EVENT' || a.type === 'HEARING') && !a.allDay;
}

export function activitySchedule(a: Pick<Activity, 'type' | 'allDay' | 'dueDate' | 'startAt'>): {
  day: string | null;
  startTime?: string;
} {
  const start = splitDateTime(a.startAt);
  if (hasScheduledTime(a)) return { day: start.date || a.dueDate, startTime: start.time };
  return { day: a.dueDate ?? (start.date || null) };
}

/** Período do evento para o seletor de data. Sem horário (dia inteiro), "Incluir hora" parte das 9h, por 30 minutos. */
export function eventPeriod(a: Pick<Activity, 'allDay' | 'dueDate' | 'startAt'> & { endAt?: string | null }) {
  const start = splitDateTime(a.startAt);
  const day = a.allDay ? (a.dueDate ?? start.date) : start.date;
  const end = a.allDay && a.endAt ? brasiliaDateTime(a.endAt) : splitDateTime(a.endAt);
  return {
    day,
    startTime: a.allDay ? '09:00' : start.time,
    endDay: end.date || day,
    endTime: a.allDay ? '09:30' : end.time || start.time,
    allDay: a.allDay,
  } satisfies CalendarPeriod;
}

/** Sem dia, a tarefa fica sem data. `period` vale para o evento: grava também o término e o dia inteiro. */
export function rescheduleActivity(
  id: string,
  day: string | null,
  startTime?: string,
  period?: CalendarPeriod,
) {
  if (period) {
    const { allDay, endDay, endTime } = period;
    return api.put<ActivityDetail>(`/activities/${id}?scope=this`, {
      allDay,
      startAt: allDay ? brasiliaDayStart(period.day) : combineDateTime(period.day, period.startTime),
      endAt: allDay ? brasiliaDayStart(endDay) : combineDateTime(endDay, endTime),
    });
  }
  if (!day) return api.post<ActivityDetail>(`/activities/${id}/reschedule`, { preset: 'NONE' });
  if (startTime !== undefined) {
    return api.patch<ActivityDetail>(`/activities/${id}/quick`, { startAt: combineDateTime(day, startTime) });
  }
  return api.post<ActivityDetail>(`/activities/${id}/reschedule`, { preset: 'DATE', date: day });
}

/** Data/hora de exibição de uma atividade (dd/mm/aaaa [HH:mm]). */
export function whenLabel(a: Pick<Activity, 'type' | 'startAt' | 'endAt' | 'dueDate' | 'allDay'>): string {
  // Registro: data (e hora, se informada) do fato registrado, guardada em `startAt`.
  if (a.type === 'RECORD' && a.startAt) {
    // Só com a data, o dia é o de Brasília, como o servidor o grava; com a hora, vale o fuso da pessoa.
    if (a.allDay) return date(brasiliaDateTime(a.startAt).date);
    return `${date(splitDateTime(a.startAt).date)} ${time(a.startAt)}`;
  }
  const { day, startTime } = activitySchedule(a);
  // O que termina em outro dia mostra as duas datas.
  const endDay = a.endAt && (a.allDay ? brasiliaDateTime(a.endAt) : splitDateTime(a.endAt)).date;
  if (day && endDay && endDay > day)
    return startTime
      ? `${date(day)} ${startTime} – ${date(endDay)} ${time(a.endAt)}`
      : `${date(day)} – ${date(endDay)}`;
  return startTime ? `${date(day)} ${startTime}${a.endAt ? ` – ${time(a.endAt)}` : ''}` : date(day);
}

// Data, responsável, status e prioridade sem moldura nem fundo, alinhados ao rótulo; nos editáveis (com a seta), o hover e a lista
// aberta dão o fundo cinza claro (24/12/2026, pedido do dono), que passa 8 px do texto de cada lado sem deslocá-lo.
// Campos do painel (data, responsável, status, prioridade): texto e ícones em cinza escuro, ícones e seta com 16 px (a escala `xs`,
// junto do texto de 14 px), no lugar dos 11 px das etiquetas.
export const fieldBadgeClass =
  'badge-plain justify-start px-0 text-left text-sm font-normal normal-case outline-0 text-foreground/85 [&>:is(svg,[data-symbol])]:size-3! [&:is(a,button)]:-mx-2 [&:is(a,button)]:-my-0.5 [&:is(a,button)]:min-h-6 [&:is(a,button)]:rounded-full [&:is(a,button)]:px-2 [&:is(a,button):hover]:bg-foreground/6 [&:is(a,button):hover]:text-foreground [&:is(a,button)[aria-expanded=true]]:bg-foreground/6 [&:is(a,button)[aria-expanded=true]]:text-foreground';
