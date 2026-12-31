import { Card as CalendarCard } from '@orvya/ui/shadcn/card';
import { Tooltip } from '@orvya/ui';
import { Banner } from '@orvya/ui';
import { addDaysIso, isCivilDate, plural, splitDateTime, todayIso } from '@/lib/format';
import { Permissions } from '@orvya/shared';
import { ErrorCard } from '@/components/ErrorCard';
import { DEFAULT_PAGE_SIZE, Pagination } from '@orvya/ui';
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type MouseEvent,
  type PointerEvent,
} from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { ACTIVITY_STATUS_LABEL, ACTIVITY_TYPE_LABEL, ACTIVITY_TYPES, type ActivityType } from '@orvya/shared';
import {
  Icon,
  Button,
  Dropdown,
  EmptyState,
  FilterButton,
  FilterChecklist,
  FilterChoice,
  type FilterField,
  type MenuItem,
  MiniCalendar,
  PageHeader,
  PeriodNav,
  Popover,
  Skeleton,
  Segmented,
  nextWeekdayIso,
  useConfirm,
  useContextMenu,
  useToast,
} from '@orvya/ui';
import { useQuickAdd } from '@/app/quickAdd';
import { TYPE_PLURAL } from '@/lib/activityAppearance';
import { api, errorMessage } from '@/lib/api';
import { useMe, usePerms } from '@/lib/auth';
import { useMembers } from '@/lib/lookups';
import {
  TYPE_COLOR,
  invalidateActivities,
  reopenConfirm,
  whenLabel,
  type Activity,
  type ActivityDetail,
  type Page,
} from '@/modules/activities/api';
import { ActivityList } from '@/modules/activities/ActivityList';
import { ActivityPage } from '@/modules/activities/ActivityOverlay';
import { ActivityBulkScope } from '@/modules/activities/ActivityBulk';
import {
  completeActivity,
  useCancellationPrompt,
  useCompletionPrompt,
} from '@/modules/activities/ActivityCompletion';
import { Button as ShadButton } from '@orvya/ui/shadcn/button';
import { cn } from '@orvya/ui/lib/utils';

import { AddActionButton } from '@/components/AddButton';
import {
  DOW,
  MAX_DAYS,
  MIN_DAYS,
  MONTHS,
  addMinutes,
  addMonths,
  clockOf,
  d0,
  dow,
  durationOf,
  fullDate,
  hasEnded,
  isTimed,
  isWeekend,
  longDate,
  minutesOf,
  nowMinutes,
  rangeOf,
  shiftDays,
  shortDate,
  spInstant,
  visibleDays,
  weekNumber,
  type View,
} from './calendarDates';
import { useCalendarPrefs } from './calendarPrefs';
import { CalendarShortcutsModal, useCalendarShortcuts, type CalendarCommand } from './CalendarShortcuts';
import { CalendarContentList } from './CalendarContentList';
import { CalendarSidePanel } from './CalendarSidePanel';

/* Classes compartilhadas da agenda (doc 01 §3.4; doc 02 §4.17; screenshot 12). */
/** Fundo claro com a cor do tipo da atividade (`--type-color`). */
const typeTint = 'bg-[color-mix(in_srgb,var(--type-color)_15%,var(--background))]';
/** Atividade sem horário (linha "Dia todo" e mês). */
/** Hover das atividades: mantém o fundo da cor do tipo, um pouco mais escuro. */
const chipHover =
  'hover:brightness-[0.97] hover:bg-[color-mix(in_srgb,var(--type-color)_15%,var(--background))] hover:text-foreground dark:hover:bg-muted/50';
const chipEv = cn(
  'block h-auto w-full justify-start overflow-hidden px-2.5 py-0.5 text-left text-xs text-ellipsis whitespace-nowrap text-foreground md:text-sm',
  chipHover,
  typeTint,
);
/**
 * Atividade no mês e no "Dia todo" do dia e da semana: pílula (31/12/2026, pedido do dono; antes, cantos de 6 px), com
 * texto menor.
 */
const chipPill = cn(chipEv, 'flex items-center gap-1 rounded-full! py-1 text-xs md:text-xs');
const strike = 'text-muted-foreground line-through';
/** Sábado e domingo num fundo um pouco mais escuro. */
const weekendTint = 'bg-muted/25';
/** Concluída/cancelada aparece só riscada na grade: o texto oculto leva a situação ao nome acessível. */
const statusNote = (a: { status: keyof typeof ACTIVITY_STATUS_LABEL }) =>
  a.status !== 'OPEN' ? <span className="sr-only">{` (${ACTIVITY_STATUS_LABEL[a.status]})`}</span> : null;
const activityTitle = 'activity-title calendar-activity-title min-w-0 truncate text-xs';
/** Horário ao lado do título nas atividades com hora marcada. */
function ActivityTime({ a }: { a: Activity }) {
  return (
    <span className="shrink-0 self-center text-xs leading-none font-normal tabular">
      {whenLabel(a).slice(11, 16)}
    </span>
  );
}
/** Coluna das horas à esquerda da grade. */
const gutter =
  'relative w-11 flex-none px-1 py-2 text-center text-sm leading-[1.2] text-muted-foreground md:w-14';
/** No celular a grade da semana rola na horizontal: a coluna das horas fica presa à esquerda, acima das atividades. */
const stickyGutter = 'max-md:sticky max-md:left-0 max-md:z-[5] max-md:bg-background';

/** Evento e audiência que já terminaram ficam mais claros. */
const ended = 'opacity-70';
/** Feriado: informa o dia, sem ser uma atividade. */
const holidayChip =
  'block min-w-0 truncate rounded-full bg-muted px-2.5 py-1 text-xs leading-4 text-muted-foreground';

const VIEW_LABEL: Record<Exclude<View, 'days'>, string> = {
  list: 'Lista',
  day: 'Dia',
  week: 'Semana',
  month: 'Mês',
};
type OpenMenu = (event: MouseEvent<HTMLElement>, a: Activity) => void;
type Holidays = Map<string, string[]>;

/** Feriados nacionais e os cadastrados pelo escritório, por dia, nos anos do período. */
function useHolidays(range: { from: string; to: string }, enabled: boolean): Holidays {
  const years = [...new Set([range.from.slice(0, 4), range.to.slice(0, 4)])].map(Number);
  const queries = useQueries({
    queries: years.map((year) => ({
      queryKey: ['holidays', year],
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        api.get<{ date: string; name: string }[]>('/holidays', { year }, { signal }),
      staleTime: 60 * 60_000,
      enabled,
    })),
  });
  const byDay: Holidays = new Map();
  if (enabled)
    for (const q of queries)
      for (const h of q.data ?? []) byDay.set(h.date, [...(byDay.get(h.date) ?? []), h.name]);
  return byDay;
}

/**
 * O calendário dentro do Início (31/12/2026, pedido do dono), em lista ou em conteúdo: sem o cabeçalho da página e sem os
 * atalhos do teclado, e arrumado pela largura do bloco (`@container/block`), não pela da tela.
 */
export interface HomeCalendar {
  content: boolean;
  onContent: (content: boolean) => void;
}

export default function CalendarPage({ home }: { home?: HomeCalendar }) {
  const me = useMe();
  const perms = usePerms();
  const quickAdd = useQuickAdd();
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const { members } = useMembers();
  const [params, setParams] = useSearchParams();
  // Sem visão na URL, a agenda abre sempre "Por semana"; no Início, em lista.
  // "Calendário de conteúdo" (`?content=<atividade>`): os cartões no painel e a atividade escolhida ao lado. O período é o
  // da lista (o mês), aonde o botão volta.
  const contentMode = home ? home.content : params.has('content');
  const contentId = params.get('content') || null;
  const view = (
    contentMode
      ? 'list'
      : ['day', 'days', 'week', 'month', 'list'].includes(params.get('view') ?? '')
        ? params.get('view')
        : home
          ? 'list'
          : 'week'
  ) as View;
  const dayCount = Math.min(MAX_DAYS, Math.max(MIN_DAYS, Math.trunc(Number(params.get('days'))) || 3));
  const prefs = useCalendarPrefs();
  const askCompletion = useCompletionPrompt();
  const askCancellation = useCancellationPrompt();
  const contextMenu = useContextMenu();
  const [recenter, setRecenter] = useState(0);
  const [picking, setPicking] = useState(false);
  const [helping, setHelping] = useState(false);
  const periodButton = useRef<HTMLButtonElement>(null);
  const date = isCivilDate(params.get('date') ?? '') ? params.get('date')! : todayIso();
  const overdueMode = params.get('status') === 'OVERDUE';
  const setParam = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams(params);
    if ('date' in patch || 'view' in patch) {
      p.delete('from');
      p.delete('to');
    }
    if (['date', 'view', 'filters', 'status'].some((key) => key in patch)) {
      p.delete('calendar.page');
      // Outro período ou filtro traz outras atividades: a escolha recomeça.
      if (contentMode) p.set('content', '');
    }
    for (const [k, v] of Object.entries(patch)) v === null ? p.delete(k) : p.set(k, v);
    setParams(p, { replace: true });
  };

  // Apenas filtros aplicados ficam na URL; cada escolha vale na hora.
  const defaults = {
    people: [] as string[],
    roles: ROLES,
    types: [...ACTIVITY_TYPES],
    status: 'OPEN',
  };
  let applied = defaults;
  try {
    const parsed = JSON.parse(params.get('filters') ?? 'null');
    if (
      parsed &&
      Array.isArray(parsed.people) &&
      parsed.people.length <= 200 &&
      parsed.people.every((id: unknown) => typeof id === 'string' && id.length <= 100) &&
      Array.isArray(parsed.roles) &&
      parsed.roles.every((role: string) => ROLES.includes(role)) &&
      Array.isArray(parsed.types) &&
      parsed.types.every((type: ActivityType) => (ACTIVITY_TYPES as readonly string[]).includes(type)) &&
      ['OPEN', 'DONE', 'CANCELED', 'ALL'].includes(parsed.status)
    )
      applied = parsed;
  } catch {
    /* URL inválida usa os filtros padrão. */
  }
  const { people, roles, types, status } = applied;

  const from = params.get('from') ?? '';
  const to = params.get('to') ?? '';
  const hasCustomRange = view === 'list' && isCivilDate(from) && isCivilDate(to) && from <= to;
  const range = hasCustomRange ? { from, to } : rangeOf(view, date, dayCount, prefs.weekends);
  const filters = {
    view: 'calendar',
    from: overdueMode ? undefined : range.from,
    to: overdueMode ? undefined : range.to,
    types: types.length && types.length < 4 ? types.join(',') : undefined,
    status: overdueMode ? 'OVERDUE' : status === 'ALL' ? undefined : status,
    people: people.length ? people.join(',') : undefined,
    roles: people.length && roles.length < 3 ? roles.join(',') : undefined,
  };
  const listQ = useQuery({
    queryKey: ['activities', 'calendar', filters],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      api.get<Page<Activity>>('/activities', filters, { signal }),
  });
  const anyQ = useQuery({
    queryKey: ['activities', 'any'],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      api.get<Page<Activity>>('/activities', { limit: 1 }, { signal }),
    staleTime: 60_000,
  });
  // Enquanto a mudança de horário é gravada, a atividade já aparece no lugar novo.
  const [moved, setMoved] = useState<Record<string, Partial<Activity>>>({});
  const items = useMemo(
    () => (listQ.data?.items ?? []).map((a) => (moved[a.id] ? { ...a, ...moved[a.id] } : a)),
    [listQ.data, moved],
  );
  const holidays = useHolidays(range, prefs.holidays && view !== 'list');
  const hiddenOnWeekend =
    prefs.weekends || view === 'list' || view === 'day'
      ? 0
      : items.filter((a) => a.dueDate && isWeekend(a.dueDate)).length;
  const byDay = useMemo(() => {
    const m = new Map<string, Activity[]>();
    for (const a of items) if (a.dueDate) m.set(a.dueDate, [...(m.get(a.dueDate) ?? []), a]);
    return m;
  }, [items]);

  // "Atrasadas" não é uma situação guardada nos filtros: é o modo do endereço (`status=OVERDUE`), sem período e em lista.
  const applyFilters = (next: CalendarFilters) => {
    const overdue = next.status === 'OVERDUE';
    setParam({
      filters: JSON.stringify({ ...next, status: overdue ? status : next.status }),
      status: overdue ? 'OVERDUE' : null,
      ...(overdue && !overdueMode ? { view: 'list' } : {}),
    });
  };
  const open = (id: string) => setParam({ [contentMode ? 'content' : 'activity']: id });
  /** A atividade que acabou de sair (concluída, cancelada ou excluída) não volta a ser escolhida sozinha. */
  const [left, setLeft] = useState<string | null>(null);
  // Sem escolha, abre a próxima a partir de hoje; se todas já passaram, a primeira.
  const suggested = useMemo(() => {
    const rest = items.filter((a) => a.id !== left);
    const today = todayIso();
    return (rest.find((a) => a.dueDate && a.dueDate >= today) ?? rest[0])?.id ?? null;
  }, [items, left]);
  const shownId = contentId ?? suggested;
  useEffect(() => {
    if (contentMode && !contentId && suggested) setParam({ content: suggested });
  }, [contentMode, contentId, suggested]);
  const nextContent = () => {
    const at = items.findIndex((a) => a.id === shownId);
    setLeft(shownId);
    setParam({ content: (items[at + 1] ?? items[at - 1])?.id ?? '' });
  };
  // A barra muda de lugar com o modo: pelo teclado, o foco continua no botão que o trocou.
  const contentButton = useRef<HTMLButtonElement>(null);
  const keepFocus = useRef(false);
  useEffect(() => {
    if (keepFocus.current) contentButton.current?.focus();
    keepFocus.current = false;
  }, [contentMode]);
  /** O botão leva à outra exibição, os cartões ou a lista, no mesmo período. */
  const contentLabel = contentMode ? 'Calendário de lista' : 'Calendário de conteúdo';
  const toggleContent = () => {
    if (!contentMode) prefs.setPanel(true);
    home?.onContent(!contentMode);
    setParam(
      contentMode
        ? { content: null, view: 'list', from: params.get('from'), to: params.get('to') }
        : { content: '' },
    );
  };
  const move = (dir: -1 | 1) => {
    const next =
      view === 'day'
        ? shiftDays(date, dir, prefs.weekends)
        : view === 'days'
          ? shiftDays(date, dir * dayCount, prefs.weekends)
          : view === 'week'
            ? addDaysIso(date, 7 * dir)
            : addMonths(date, dir);
    setParam({ date: next });
  };
  const goToday = () => {
    setParam({ date: null, ...(overdueMode ? { status: null } : {}) });
    setRecenter((n) => n + 1);
  };
  const showView = (next: View, days?: number) =>
    setParam({
      view: next,
      status: null,
      days: next === 'days' ? String(days ?? dayCount) : null,
      content: null,
    });

  const canEdit = (a: Activity) =>
    !perms.readOnly && !!perms.member && Permissions.canEditActivity(perms.member, a);
  const canCreateEvent = !perms.readOnly && perms.canCreateActivity('EVENT');
  const createEvent = (day: string, time?: string, durationMinutes?: number) => {
    if (canCreateEvent) quickAdd('EVENT', { date: day, time, durationMinutes });
  };

  /** A última mudança feita na grade pode ser desfeita pelo aviso ou com Ctrl+Z. */
  const lastChange = useRef<(() => Promise<void>) | null>(null);
  const offerUndo = (message: string, back: () => Promise<unknown>) => {
    const id = 'calendar-undo';
    const undo = async () => {
      if (lastChange.current !== undo) return;
      lastChange.current = null;
      try {
        await back();
        toast.success('Mudança desfeita.', { id });
      } catch (e) {
        toast.error(errorMessage(e), { id });
      }
      invalidateActivities(qc);
    };
    lastChange.current = undo;
    toast.success(message, { id, action: { label: 'Desfazer', onClick: () => void undo() } });
  };

  const pendingMoves = useRef(new Set<string>());
  /** Grava uma mudança da grade, que já aparece aplicada, e oferece desfazer. */
  const change = async (
    a: Activity,
    shown: Partial<Activity>,
    message: string,
    save: () => Promise<() => Promise<unknown>>,
    confirmed?: () => Promise<boolean>,
  ) => {
    if (!canEdit(a) || pendingMoves.current.has(a.id)) return;
    pendingMoves.current.add(a.id);
    try {
      if (confirmed && !(await confirmed())) return;
      setMoved((current) => ({ ...current, [a.id]: shown }));
      const back = await save();
      offerUndo(message, back);
      invalidateActivities(qc);
      // Espera a consulta que a linha acima já disparou, para a atividade não voltar ao lugar antigo por um instante.
      await qc.refetchQueries(
        { queryKey: ['activities', 'calendar'], type: 'active' },
        { cancelRefetch: false },
      );
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      pendingMoves.current.delete(a.id);
      setMoved(({ [a.id]: _done, ...rest }) => rest);
    }
  };
  const reschedule = (a: Activity, to: { startAt: string } | { dueDate: string }) => {
    const timed = 'startAt' in to;
    if (
      timed ? new Date(to.startAt).getTime() === new Date(a.startAt ?? 0).getTime() : to.dueDate === a.dueDate
    )
      return;
    if (canEdit(a) && (a.recurrenceParentId || a.recurrenceRule)) {
      quickAdd(a.type, { editId: a.id });
      return;
    }
    const shown: Partial<Activity> = timed
      ? {
          startAt: to.startAt,
          endAt: a.endAt && addMinutes(to.startAt, durationOf(a)),
          dueDate: splitDateTime(to.startAt).date,
        }
      : to;
    void change(
      a,
      shown,
      'Atividade reagendada.',
      async () => {
        await api.patch(`/activities/${a.id}/quick`, to);
        return () =>
          api.patch(`/activities/${a.id}/quick`, timed ? { startAt: a.startAt } : { dueDate: a.dueDate });
      },
      a.type === 'DEADLINE' || a.type === 'HEARING'
        ? () =>
            confirm({
              title: `Reagendar ${ACTIVITY_TYPE_LABEL[a.type].toLowerCase()}`,
              message: `${a.title}. De ${whenLabel(a)} para ${whenLabel({ ...a, ...shown })}.`,
              confirmLabel: 'Reagendar',
            })
        : undefined,
    );
  };
  /** Outro dia, no mesmo horário. */
  const moveToDay = (a: Activity, day: string) =>
    reschedule(a, isTimed(a) ? { startAt: spInstant(day, minutesOf(a.startAt!)) } : { dueDate: day });
  const resize = (a: Activity, minutes: number) => {
    const endAt = addMinutes(a.startAt!, minutes);
    const save = (version: number, end: string | null) =>
      api.put<ActivityDetail>(
        `/activities/${a.id}?scope=this`,
        { endAt: end },
        { 'If-Match': String(version) },
      );
    void change(a, { endAt }, 'Duração alterada.', async () => {
      const saved = await save(a.version, endAt);
      return () => save(saved.version, a.endAt);
    });
  };

  const run = async (loading: string, done: string, task: () => Promise<unknown>) => {
    const id = toast.loading(loading);
    try {
      await task();
      toast.success(done, { id });
      invalidateActivities(qc);
    } catch (e) {
      toast.error(errorMessage(e), { id });
      throw e;
    }
  };
  const menuOf = (a: Activity): MenuItem[] => {
    const editable = canEdit(a);
    const closable = !perms.readOnly && !!perms.member && Permissions.canCompleteActivity(perms.member, a);
    const start = isTimed(a) ? splitDateTime(a.startAt) : null;
    const today = todayIso();
    return [
      { label: 'Abrir', icon: <Icon name="expand" />, onClick: () => open(a.id) },
      {
        label: 'Editar',
        icon: <Icon name="pen-to-square" />,
        hidden: !editable,
        onClick: () => quickAdd(a.type, { editId: a.id }),
      },
      {
        label: 'Duplicar',
        icon: <Icon name="clone" />,
        hidden: perms.readOnly || !perms.canCreateActivity(a.type),
        onClick: () =>
          quickAdd(a.type, {
            date: a.dueDate ?? undefined,
            time: start?.time,
            durationMinutes: start && a.endAt ? durationOf(a) : undefined,
            title: a.title,
            titleItemId: a.titleItemId ?? undefined,
            description: a.description ?? undefined,
            ...(a.matter ? { matterId: a.matter.id, matterLabel: a.matter.title } : {}),
            ...(a.consultation
              ? { consultationId: a.consultation.id, consultationLabel: a.consultation.subject }
              : {}),
            ...(a.contact ? { contactId: a.contact.id, contactLabel: a.contact.name } : {}),
          }),
      },
      {
        label: 'Reagendar',
        icon: <Icon name="calendar" />,
        hidden: !editable || a.status !== 'OPEN',
        items: [
          { label: 'Hoje', disabled: a.dueDate === today, onClick: () => moveToDay(a, today) },
          { label: 'Amanhã', onClick: () => moveToDay(a, addDaysIso(today, 1)) },
          { label: 'Próxima segunda', onClick: () => moveToDay(a, nextWeekdayIso(1, today)) },
        ],
      },
      { separator: true },
      {
        label: 'Concluir',
        icon: <Icon name="check" />,
        hidden: !closable || a.status !== 'OPEN',
        onClick: () =>
          void askCompletion(a, (input) =>
            run('Concluindo atividade…', 'Atividade concluída.', () => completeActivity(a.id, input)),
          ),
      },
      {
        label: 'Reabrir',
        icon: <Icon name="undo" />,
        hidden: !closable || a.status === 'OPEN',
        onClick: () =>
          void (async () => {
            if (await confirm(reopenConfirm(a)))
              await run('Reabrindo atividade…', 'Atividade reaberta.', () =>
                api.post(`/activities/${a.id}/reopen`),
              ).catch(() => undefined);
          })(),
      },
      {
        label: 'Cancelar',
        icon: <Icon name="times-circle" />,
        hidden: !closable || a.status !== 'OPEN',
        onClick: () => void askCancellation(a),
      },
    ];
  };
  const openMenu: OpenMenu = (event, a) => contextMenu.open(event, a.id, () => menuOf(a));

  const command = (name: CalendarCommand) => {
    const grid = view !== 'list' && view !== 'month';
    if (name === 'day' || name === 'week' || name === 'month' || name === 'list') showView(name);
    else if (name.startsWith('days-')) showView('days', Number(name.slice(5)));
    else if (name === 'today') goToday();
    else if (name === 'previous' || name === 'next') {
      if (overdueMode) return false;
      move(name === 'next' ? 1 : -1);
    } else if (name === 'goto') setPicking(true);
    else if (name === 'create') createEvent(date);
    else if (name === 'panel') prefs.setPanel(!prefs.panel);
    else if (name === 'weekends') prefs.setWeekends(!prefs.weekends);
    else if (name === 'zoom-in' || name === 'zoom-out') {
      if (!grid) return false;
      prefs.zoom(name === 'zoom-in' ? 1 : -1);
    } else if (name === 'undo') {
      if (!lastChange.current) return false;
      void lastChange.current();
    } else setHelping(true);
    return true;
  };
  // No Início, as teclas não são do calendário.
  useCalendarShortcuts((name) => !home && command(name));

  const days = visibleDays(view, date, dayCount, prefs.weekends);
  const title = overdueMode
    ? 'Atividades atrasadas'
    : hasCustomRange && from === to
      ? date === todayIso()
        ? `Hoje, ${longDate(date)}`
        : longDate(date)
      : view === 'day'
        ? fullDate(date)
        : view === 'week' || view === 'days' || hasCustomRange
          ? `${shortDate(hasCustomRange ? range.from : days[0])} – ${shortDate(hasCustomRange ? range.to : days.at(-1)!)}/${range.to.slice(0, 4)}`
          : `${MONTHS[Number(date.slice(5, 7)) - 1]} de ${date.slice(0, 4)}`;

  const addItems = ACTIVITY_TYPES.map((t) => ({
    label: ACTIVITY_TYPE_LABEL[t],
    onClick: () => quickAdd(t, { date }),
    hidden: !perms.canCreateActivity(t),
  }));
  const activeMembers = members.filter((m) => m.status === 'ACTIVE');
  const peopleLabel =
    people.length === 1 && people[0] === me.user.id
      ? 'minhas atribuições'
      : people
          .map((id) =>
            id === me.user.id ? 'eu' : (members.find((m) => m.userId === id)?.name ?? 'pessoa removida'),
          )
          .join(', ');
  const typeLabel = types.map((t) => TYPE_PLURAL[t]).join(', ');

  const apply = (patch: Partial<CalendarFilters>) =>
    applyFilters({ people, roles, types, status: overdueMode ? 'OVERDUE' : status, ...patch });
  // Tudo marcado é o mesmo que sem filtro: a lista aparece desmarcada, e desmarcar o último volta a mostrar tudo.
  const filterFields: FilterField[] = [
    {
      key: 'people',
      title: 'Pessoas',
      value: people.length ? peopleLabel : '',
      onClear: () => apply({ people: [], roles: ROLES }),
      children: (
        <FilterChecklist
          label="Pessoas"
          options={[...activeMembers]
            .sort((a, b) => Number(b.userId === me.user.id) - Number(a.userId === me.user.id))
            .map((m) => ({ value: m.userId, label: m.userId === me.user.id ? `${m.name} (eu)` : m.name }))}
          value={people}
          onChange={(next) => apply({ people: next })}
        />
      ),
    },
    {
      key: 'roles',
      title: 'Atribuição',
      value:
        roles.length < ROLES.length
          ? ROLE_OPTIONS.filter((o) => roles.includes(o.value))
              .map((o) => o.label)
              .join(', ')
          : '',
      onClear: () => apply({ roles: ROLES }),
      children: (
        <FilterChecklist
          label="Atribuição"
          options={ROLE_OPTIONS}
          value={roles.length < ROLES.length ? roles : []}
          onChange={(next) => apply({ roles: next.length ? next : ROLES })}
        />
      ),
    },
    {
      key: 'status',
      title: 'Situação',
      value: overdueMode ? STATUS_LABEL.OVERDUE : status === 'ALL' ? '' : (STATUS_LABEL[status] ?? status),
      onClear: () => (overdueMode ? setParam({ status: null }) : apply({ status: 'ALL' })),
      children: (
        <FilterChoice
          label="Situação"
          options={STATUS_OPTIONS}
          value={overdueMode ? 'OVERDUE' : status}
          onChange={(next) => apply({ status: next })}
        />
      ),
    },
    {
      key: 'types',
      title: 'Exibir',
      value: types.length < ACTIVITY_TYPES.length ? typeLabel : '',
      onClear: () => apply({ types: [...ACTIVITY_TYPES] }),
      children: (
        <FilterChecklist
          label="Tipos de atividade"
          options={ACTIVITY_TYPES.map((type) => ({ value: type, label: TYPE_PLURAL[type] }))}
          value={types.length < ACTIVITY_TYPES.length ? types : []}
          onChange={(next) => apply({ types: next.length ? (next as ActivityType[]) : [...ACTIVITY_TYPES] })}
        />
      ),
    },
  ];
  const customFilters =
    people.length > 0 ||
    roles.length < ROLES.length ||
    types.length < ACTIVITY_TYPES.length ||
    overdueMode ||
    status !== 'OPEN';

  const checked = (on: boolean) => <Icon name="check" className={cn(!on && 'invisible')} />;
  const option = (label: string, on: boolean, toggle: (next: boolean) => void): MenuItem => ({
    label: (
      <>
        {label}
        <span className="sr-only">{on ? ' (ativado)' : ' (desativado)'}</span>
      </>
    ),
    icon: checked(on),
    onClick: () => toggle(!on),
  });
  const timeGrid = view === 'day' || view === 'days' || view === 'week';
  const displayItems: MenuItem[] = [
    {
      label: 'Número de dias',
      icon: checked(view === 'days'),
      items: Array.from({ length: MAX_DAYS - MIN_DAYS + 1 }, (_, i) => i + MIN_DAYS).map((n) => ({
        label: `${n} dias`,
        icon: checked(view === 'days' && n === dayCount),
        onClick: () => showView('days', n),
      })),
    },
    { separator: true },
    option('Fins de semana', prefs.weekends, prefs.setWeekends),
    option('Feriados', prefs.holidays, prefs.setHolidays),
    option('Número da semana', prefs.weekNumbers, prefs.setWeekNumbers),
    { separator: true, hidden: !timeGrid },
    {
      label: 'Horas maiores',
      icon: <Icon name="plus" />,
      hidden: !timeGrid,
      disabled: !prefs.canZoomIn,
      onClick: () => prefs.zoom(1),
    },
    {
      label: 'Horas menores',
      icon: <Icon name="minus" />,
      hidden: !timeGrid,
      disabled: !prefs.canZoomOut,
      onClick: () => prefs.zoom(-1),
    },
    { separator: true, hidden: !!home },
    {
      label: 'Atalhos do teclado',
      icon: <Icon name="key" />,
      hidden: !!home,
      onClick: () => setHelping(true),
    },
  ];

  if (anyQ.data && anyQ.data.total === 0)
    return (
      <>
        {listQ.data && listQ.data.total !== undefined && listQ.data.total > items.length && (
          <Banner tone="warning">
            Exibindo {items.length} de {listQ.data.total} atividades. Reduza o período ou aplique filtros para
            consultar as demais.
          </Banner>
        )}
        {!home && <PageHeader title="Calendário" />}
        <EmptyState
          illustration="calendar"
          title="Gerencie todas as atividades do seu escritório"
          action={
            <Dropdown
              trigger={(tp) => (
                <Button icon={<Icon name="plus" />} {...tp}>
                  Adicionar atividade
                </Button>
              )}
              items={addItems}
            />
          }
        />
      </>
    );

  const periodTitle = title.charAt(0).toLocaleUpperCase('pt-BR') + title.slice(1);
  /** "Dez 26", na barra só com ícones; o período por extenso fica na dica. */
  const shownMonth = hasCustomRange ? range.from : date;
  const monthName = MONTHS[Number(shownMonth.slice(5, 7)) - 1];
  const periodShort = overdueMode
    ? 'Atrasadas'
    : `${monthName.charAt(0).toLocaleUpperCase('pt-BR')}${monthName.slice(1, 3)} ${shownMonth.slice(2, 4)}`;
  // Na grade, a barra fica acima dela, ao lado do painel. No "Calendário de conteúdo", logo abaixo do título, só com ícones
  // e sem as visualizações: o próprio botão dele volta à grade.
  const controls = (
    <div
      className={cn(
        'flex min-w-0 flex-col gap-3',
        // A linha de filtros fechada ainda ocupa os 8 px do intervalo da barra; aberta, a margem é inteira.
        contentMode && 'mb-2 has-[[data-filter-row][data-state=open]]:mb-4',
      )}
      role="group"
      aria-label="Controles do calendário"
    >
      {/* Na barra das listagens (page-toolbar): controles de 32 px e 8 px entre eles (17/12/2026). */}
      <div className="page-toolbar">
        <Tooltip content={prefs.panel ? 'Ocultar painel' : 'Mostrar painel'}>
          <Button
            variant="filter"
            size="icon-sm"
            className={cn(!contentMode && (home ? '@max-[960px]/block:hidden' : 'max-xl:hidden'))}
            aria-label="Painel lateral"
            aria-pressed={prefs.panel}
            onClick={() => prefs.setPanel(!prefs.panel)}
          >
            <Icon name="sidebar" />
          </Button>
        </Tooltip>
        <Tooltip content={contentLabel}>
          <Button
            variant="filter"
            size="icon-sm"
            ref={contentButton}
            aria-label={contentLabel}
            onClick={(event) => {
              keepFocus.current = event.detail === 0;
              toggleContent();
            }}
          >
            <Icon name={contentMode ? 'list' : 'newspaper'} />
          </Button>
        </Tooltip>
        {!contentMode && (
          <>
            {/* Com um número de dias escolhido em "Exibição", nenhuma das quatro fica marcada. */}
            <Segmented<View>
              ariaLabel="Visualização do calendário"
              value={view}
              onChange={(v) => showView(v)}
              options={(Object.keys(VIEW_LABEL) as (keyof typeof VIEW_LABEL)[]).map((v) => ({
                value: v,
                label: VIEW_LABEL[v],
              }))}
            />
            <Dropdown
              trigger={(tp) => (
                <Button variant="filter" size="sm" icon={<Icon name="sliders-h" />} {...tp}>
                  {view === 'days' ? `${dayCount} dias` : 'Exibição'}
                </Button>
              )}
              items={displayItems}
            />
          </>
        )}
        <FilterButton
          title="Filtros do calendário"
          iconOnly={contentMode}
          fields={filterFields}
          onClear={customFilters ? () => setParam({ filters: null, status: null }) : undefined}
        />
        {/* O período entre as setas fica ao lado do "Filtrar" (desde 05/12/2026; antes, numa linha própria acima do calendário). */}
        {contentMode ? (
          <Tooltip content="Hoje">
            <Button variant="filter" size="icon-sm" aria-label="Hoje" onClick={goToday}>
              <Icon name="calendar-check" />
            </Button>
          </Tooltip>
        ) : (
          <Button variant="filter" size="sm" onClick={goToday}>
            Hoje
          </Button>
        )}
        {/* O período é sempre o último da barra. */}
        {(contentMode || home) && (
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
        <PeriodNav
          className={
            contentMode
              ? // As setas e o período numa cápsula só, com a borda e a altura dos botões ao lado.
                'h-8 gap-0.5 rounded-full border border-border bg-card px-0.5 [&_[data-size=icon-sm]]:size-7! [&_[data-size=icon-sm]]:rounded-full! [&>span]:flex [&>span]:min-w-0'
              : '[&_[data-slot=button]]:size-7 [&_[data-slot=button]]:min-w-7 [&_[data-slot=button]]:text-muted-foreground [&_[data-slot=button]:hover]:bg-transparent! [&_[data-slot=button]:hover]:text-foreground pointer-coarse:[&_[data-slot=button]]:size-9 [&_[data-slot=button]_[data-symbol]]:size-6!'
          }
          // O período abre o mês para ir direto a uma data.
          label={
            contentMode ? (
              <Tooltip content={periodTitle}>
                <Button
                  ref={periodButton}
                  variant="ghost"
                  size="sm"
                  className="h-7! rounded-full! px-2! font-normal text-foreground tabular-nums"
                  aria-label={`Período: ${periodTitle}`}
                  aria-haspopup="dialog"
                  aria-expanded={picking}
                  onClick={() => setPicking((shown) => !shown)}
                >
                  {periodShort}
                </Button>
              </Tooltip>
            ) : (
              <ShadButton
                ref={periodButton}
                variant={null}
                className="h-8! w-auto! min-w-0 rounded-full px-3 text-sm font-normal text-foreground! hover:bg-muted!"
                aria-haspopup="dialog"
                aria-expanded={picking}
                onClick={() => setPicking((shown) => !shown)}
              >
                {periodTitle}
              </ShadButton>
            )
          }
          onPrevious={() => move(-1)}
          onNext={() => move(1)}
          disabled={overdueMode}
        />
        <Popover
          anchor={periodButton}
          open={picking}
          onClose={() => setPicking(false)}
          variant="calendar"
          role="dialog"
          label="Ir para a data"
          trapFocus
        >
          <MiniCalendar
            editable
            value={date}
            shortcuts={[{ label: 'Hoje', iso: todayIso() }]}
            onSelect={(next) => {
              setPicking(false);
              setParam({ date: next, ...(overdueMode ? { status: null } : {}) });
            }}
          />
        </Popover>
        {/* Nada some sem aviso: um prazo no sábado continua a um clique. */}
        {!contentMode && hiddenOnWeekend > 0 && (
          <Button variant="link" size="sm" onClick={() => prefs.setWeekends(true)}>
            {plural(hiddenOnWeekend, 'atividade', 'atividades')} no fim de semana
          </Button>
        )}
      </div>
    </div>
  );

  return (
    <>
      {!home && (
        <PageHeader
          title={contentMode ? 'Calendário de conteúdo' : 'Calendário'}
          // 16 px do texto do título aos botões, como dos botões aos cartões: o resto é a altura do próprio cabeçalho.
          className={contentMode ? 'mb-1' : undefined}
          actions={
            // No "Calendário de conteúdo", o "+" da barra faz o mesmo.
            !contentMode && (
              <div className="flex flex-wrap items-center justify-end gap-x-6 gap-y-2 max-sm:gap-x-2">
                <Dropdown
                  align="end"
                  trigger={(tp) => <AddActionButton text="Adicionar atividade" {...tp} />}
                  items={addItems}
                />
              </div>
            )
          }
        />
      )}

      {contentMode && controls}
      {/* À esquerda, o painel (31/12/2026, no modelo do Notion Calendar): mês, o que mostrar e pessoas; pode ser oculto e
          só aparece a partir de 1280 px. À direita, a barra (visualização, exibição, "Filtrar", "Hoje" e o período entre as
          setas), a linha que o "Filtrar" abre e as atividades. No "Calendário de conteúdo", as atividades vão para o painel
          e a escolhida ocupa a área delas. */}
      <div
        className={cn(
          'flex min-w-0 items-start',
          contentMode &&
            (home ? '@max-[720px]/block:flex-col @max-[720px]/block:gap-4' : 'max-xl:flex-col max-xl:gap-4'),
        )}
      >
        <CalendarSidePanel
          home={!!home}
          open={prefs.panel}
          date={date}
          range={timeGrid && !overdueMode ? { from: days[0], to: days.at(-1)! } : undefined}
          onDate={(next) => setParam({ date: next, ...(overdueMode ? { status: null } : {}) })}
          types={types}
          onTypes={(next) => apply({ types: next.length ? next : [...ACTIVITY_TYPES] })}
          holidays={prefs.holidays}
          onHolidays={prefs.setHolidays}
          members={[...activeMembers]
            .sort((a, b) => Number(b.userId === me.user.id) - Number(a.userId === me.user.id))
            .map((m) => ({ id: m.userId, name: m.name, me: m.userId === me.user.id }))}
          people={people}
          onPeople={(next) => apply({ people: next })}
          content={
            contentMode ? (
              <CalendarContentList
                home={!!home}
                items={items}
                loading={listQ.isLoading}
                selected={shownId}
                onSelect={open}
                onEdit={(a) => (canEdit(a) ? () => quickAdd(a.type, { editId: a.id }) : undefined)}
                menuOf={menuOf}
              />
            ) : undefined
          }
        />
        <div
          className={cn(
            'flex min-w-0 flex-1 flex-col gap-4',
            home ? '@container/block @max-[720px]/block:w-full' : 'max-xl:w-full',
          )}
        >
          {!contentMode && controls}

          {contentMode ? (
            listQ.isError ? (
              <ErrorCard error={listQ.error} onRetry={() => listQ.refetch()} />
            ) : shownId ? (
              <ActivityPage key={shownId} id={shownId} inline onClose={nextContent} />
            ) : listQ.isLoading ? (
              <Skeleton height={40} count={6} />
            ) : (
              <EmptyState compact filtered illustration="calendar" title="Nenhuma atividade encontrada" />
            )
          ) : (
            <section className="min-w-0" aria-label="Calendário">
              <CalendarCard
                className={cn(
                  'min-w-0 gap-0 overflow-hidden rounded-none border-0 pt-0 shadow-none ring-0',
                  view === 'list' && 'py-0',
                )}
                aria-label="Calendário"
              >
                {listQ.isError ? (
                  <ErrorCard error={listQ.error} onRetry={() => listQ.refetch()} />
                ) : listQ.isLoading ? (
                  <div className="p-4">
                    <Skeleton height={40} count={6} />
                  </div>
                ) : timeGrid ? (
                  <TimeGrid
                    days={days}
                    byDay={byDay}
                    holidays={holidays}
                    hourPx={prefs.hourPx}
                    weekNumbers={prefs.weekNumbers}
                    recenter={recenter}
                    onOpen={open}
                    onMenu={openMenu}
                    onDay={(d) => setParam({ view: 'day', date: d })}
                    onReschedule={reschedule}
                    onResize={resize}
                    onCreate={canCreateEvent ? createEvent : undefined}
                  />
                ) : view === 'month' ? (
                  <MonthGrid
                    date={date}
                    byDay={byDay}
                    holidays={holidays}
                    weekends={prefs.weekends}
                    weekNumbers={prefs.weekNumbers}
                    onOpen={open}
                    onMenu={openMenu}
                    onDay={(d) => setParam({ view: 'day', date: d })}
                    onMove={moveToDay}
                    onCreate={canCreateEvent ? createEvent : undefined}
                  />
                ) : (
                  <ListView key={JSON.stringify(filters)} items={items} onOpen={open} adaptive={!!home} />
                )}
              </CalendarCard>
            </section>
          )}
        </div>
      </div>
      {contextMenu.menu}
      <CalendarShortcutsModal open={helping} onClose={() => setHelping(false)} />
    </>
  );
}

/** Atividades por dia na visão mensal (desde 29/11/2026; antes, 4): as demais ficam no link "+ N atividades". */
const MONTH_DAY_MAX = 3;
const ROLE_OPTIONS = [
  { value: 'RESPONSIBLE', label: 'Responsáveis' },
  { value: 'PARTICIPANT', label: 'Envolvidos' },
  { value: 'CREATOR', label: 'Quem criou' },
];
const ROLES = ROLE_OPTIONS.map((o) => o.value);
const STATUS_OPTIONS = [
  { value: 'OPEN', label: 'A concluir' },
  { value: 'OVERDUE', label: 'Atrasadas' },
  { value: 'DONE', label: 'Concluídas' },
  { value: 'CANCELED', label: 'Canceladas' },
  { value: 'ALL', label: 'Todas' },
];
const STATUS_LABEL: Record<string, string> = Object.fromEntries(
  STATUS_OPTIONS.map((o) => [o.value, o.label]),
);

interface CalendarFilters {
  people: string[];
  roles: string[];
  types: ActivityType[];
  status: string;
}

interface Placed {
  a: Activity;
  top: number;
  height: number;
  col: number;
  cols: number;
}

/** Distribui eventos sobrepostos em colunas lado a lado. */
function layoutDay(list: Activity[], hourPx: number): Placed[] {
  const evs = list
    .filter(isTimed)
    .map((a) => {
      const start = minutesOf(a.startAt!);
      const endRaw = a.endAt ? minutesOf(a.endAt) : start + 60;
      const end =
        a.endAt && a.endAt.slice(0, 10) !== a.startAt!.slice(0, 10) && endRaw < start
          ? 24 * 60
          : Math.max(endRaw, start + 30);
      return { a, start, end };
    })
    .sort((x, y) => x.start - y.start || y.end - x.end);
  const out: Placed[] = [];
  let group: typeof evs = [];
  let groupEnd = -1;
  const flush = () => {
    const colsEnd: number[] = [];
    const placed = group.map((e) => {
      let c = colsEnd.findIndex((end) => end <= e.start);
      if (c < 0) {
        c = colsEnd.length;
        colsEnd.push(e.end);
      } else colsEnd[c] = e.end;
      return { e, c };
    });
    for (const { e, c } of placed)
      out.push({
        a: e.a,
        top: (e.start / 60) * hourPx,
        height: Math.max(22, ((e.end - e.start) / 60) * hourPx - 2),
        col: c,
        cols: colsEnd.length,
      });
    group = [];
  };
  for (const e of evs) {
    if (e.start >= groupEnd && group.length) flush();
    group.push(e);
    groupEnd = Math.max(groupEnd, e.end);
  }
  if (group.length) flush();
  return out;
}

/** Limita cada hora de início separadamente, preservando os horários reais na grade. */
function limitHourlyActivities(list: Activity[]) {
  const counts = new Map<number, number>();
  const visible = list
    .filter(isTimed)
    .sort((a, b) => minutesOf(a.startAt!) - minutesOf(b.startAt!))
    .filter((a) => {
      const hour = Math.floor(minutesOf(a.startAt!) / 60);
      const count = (counts.get(hour) ?? 0) + 1;
      counts.set(hour, count);
      return count <= 4;
    });
  return {
    visible,
    overflow: [...counts]
      .filter(([, count]) => count > 4)
      .map(([hour, count]) => ({ hour, count: count - 4 })),
  };
}

function useDayListHref() {
  const [params] = useSearchParams();
  return (day: string) => {
    const next = new URLSearchParams(params);
    next.set('view', 'list');
    next.set('date', day);
    next.set('from', day);
    next.set('to', day);
    next.delete('calendar.page');
    return { search: `?${next}` };
  };
}

/** Só as atividades abertas que a pessoa pode editar são arrastadas na grade. */
function useCanMove() {
  const perms = usePerms();
  return (activity: Activity) =>
    !perms.readOnly &&
    !!perms.member &&
    Permissions.canEditActivity(perms.member, activity) &&
    activity.status === 'OPEN';
}

/** Minutos do ponto da coluna do dia sob o ponteiro, de 15 em 15; `offset`: onde a atividade arrastada foi pega. */
function minutesIn(column: Element, clientY: number, hourPx: number, offset = 0) {
  const y = clientY - column.getBoundingClientRect().top;
  return Math.max(0, Math.min(24 * 60 - 15, Math.round(((y / hourPx) * 60 - offset) / 15) * 15));
}
const minutesAt = (e: MouseEvent<HTMLElement>, hourPx: number, offset = 0) =>
  minutesIn(e.currentTarget, e.clientY, hourPx, offset);

/** A duração muda pela borda de baixo; a série e o que termina em outro dia ficam com o formulário. */
const canResize = (a: Activity) =>
  !a.recurrenceParentId &&
  !a.recurrenceRule &&
  (!a.endAt || splitDateTime(a.endAt).date === splitDateTime(a.startAt).date);

function TimeGrid({
  days,
  byDay,
  holidays,
  hourPx,
  weekNumbers,
  recenter,
  onOpen,
  onMenu,
  onDay,
  onReschedule,
  onResize,
  onCreate,
}: {
  days: string[];
  byDay: Map<string, Activity[]>;
  holidays: Holidays;
  hourPx: number;
  weekNumbers: boolean;
  /** Muda a cada "Hoje": a grade volta a mostrar o horário atual. */
  recenter: number;
  onOpen: (id: string) => void;
  onMenu: OpenMenu;
  onDay: (day: string) => void;
  onReschedule: (a: Activity, to: { startAt: string } | { dueDate: string }) => void;
  onResize: (a: Activity, minutes: number) => void;
  onCreate?: (date: string, time?: string, durationMinutes?: number) => void;
}) {
  const canMove = useCanMove();
  const dayListHref = useDayListHref();
  const hourlyByDay = new Map(days.map((day) => [day, limitHourlyActivities(byDay.get(day) ?? [])]));
  const [nowMin, setNowMin] = useState(nowMinutes);
  const today = todayIso();
  const drag = useRef<{ a: Activity; offsetMin: number } | null>(null);
  // Onde a atividade arrastada, esticada ou nova vai ficar, com o horário.
  const [preview, setPreview] = useState<{ day: string; start: number; end: number } | null>(null);
  const show = (day: string, start: number, end: number) =>
    setPreview((p) => (p && p.day === day && p.start === start && p.end === end ? p : { day, start, end }));
  const selection = useRef<{ day: string; from: number } | null>(null);
  const sizing = useRef<{ a: Activity; day: string; start: number; end: number | null } | null>(null);
  const skipClick = useRef(false);
  const stop = () => {
    drag.current = null;
    selection.current = null;
    sizing.current = null;
    setPreview(null);
  };
  useEffect(() => {
    if (!preview) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') stop();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [preview]);
  useEffect(() => {
    const t = setInterval(() => setNowMin(nowMinutes()), 60_000);
    return () => clearInterval(t);
  }, []);
  const multi = days.length > 1;
  // Com rolagem horizontal (celular), a semana abre com o dia de hoje logo após a coluna das horas.
  const scroller = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const frame = scroller.current;
    const column = frame?.querySelector<HTMLElement>('[data-today]');
    if (!frame || !column || frame.scrollWidth <= frame.clientWidth) return;
    const gutterWidth = frame.querySelector<HTMLElement>('[data-gutter]')?.offsetWidth ?? 0;
    frame.scrollLeft +=
      column.getBoundingClientRect().left - frame.getBoundingClientRect().left - gutterWidth;
  }, [days[0], today]);
  // A grade rola dentro da moldura (desde 29/11/2026), com a linha dos dias e a do dia todo presas no topo. Ao abrir e
  // ao trocar de semana, a rolagem põe o horário atual no centro da área visível das horas.
  // A barra de rolagem só aparece enquanto a grade rola e some 1 s depois da última rolagem (desde 29/11/2026).
  const [scrolling, setScrolling] = useState(false);
  const scrollIdle = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (scrollIdle.current) clearTimeout(scrollIdle.current);
    },
    [],
  );
  const onGridScroll = () => {
    setScrolling(true);
    if (scrollIdle.current) clearTimeout(scrollIdle.current);
    scrollIdle.current = setTimeout(() => setScrolling(false), 1000);
  };
  const pinned = useRef<HTMLDivElement>(null);
  const hours = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const frame = scroller.current;
    if (!frame || !hours.current) return;
    const top = pinned.current?.offsetHeight ?? 0;
    frame.scrollTop = Math.max(
      0,
      hours.current.offsetTop + (nowMinutes() / 60) * hourPx - top - (frame.clientHeight - top) / 2,
    );
  }, [days[0], recenter]);
  // Ao mudar o tamanho das horas, o horário do meio da tela continua no meio.
  const lastHour = useRef(hourPx);
  useLayoutEffect(() => {
    const frame = scroller.current;
    const before = lastHour.current;
    lastHour.current = hourPx;
    if (!frame || !hours.current || before === hourPx) return;
    const top = pinned.current?.offsetHeight ?? 0;
    const middle = frame.scrollTop + top + (frame.clientHeight - top) / 2 - hours.current.offsetTop;
    frame.scrollTop += middle * (hourPx / before - 1);
  }, [hourPx]);

  const dragOverColumn = (e: DragEvent<HTMLDivElement>, day: string) => {
    e.preventDefault();
    const d = drag.current;
    if (!d || !isTimed(d.a)) return;
    const start = minutesAt(e, hourPx, d.offsetMin);
    show(day, start, Math.min(24 * 60, start + durationOf(d.a)));
  };
  const dropOnColumn = (e: DragEvent<HTMLDivElement>, day: string) => {
    e.preventDefault();
    const d = drag.current;
    stop();
    if (!d) return;
    if (isTimed(d.a)) onReschedule(d.a, { startAt: spInstant(day, minutesAt(e, hourPx, d.offsetMin)) });
    else onReschedule(d.a, { dueDate: day });
  };
  // Evento novo: com o mouse, arrastar num espaço vazio marca o início e o fim.
  const selectColumn = {
    onPointerDown: (e: PointerEvent<HTMLDivElement>, day: string) => {
      if (!onCreate || e.button !== 0 || e.pointerType !== 'mouse' || e.target !== e.currentTarget) return;
      e.currentTarget.setPointerCapture?.(e.pointerId);
      selection.current = { day, from: minutesAt(e, hourPx) };
    },
    onPointerMove: (e: PointerEvent<HTMLDivElement>) => {
      const s = selection.current;
      if (!s) return;
      const at = minutesAt(e, hourPx);
      if (at === s.from) setPreview(null);
      else show(s.day, Math.min(at, s.from), Math.max(at, s.from));
    },
    onPointerUp: (e: PointerEvent<HTMLDivElement>) => {
      const s = selection.current;
      if (!s) return;
      const at = minutesAt(e, hourPx);
      stop();
      if (at !== s.from) onCreate?.(s.day, clockOf(Math.min(at, s.from)), Math.abs(at - s.from));
    },
  };
  const sizeHandle = (a: Activity, day: string) => (
    <span
      aria-hidden
      data-resize=""
      className="absolute inset-x-0 bottom-0 h-1.5 cursor-ns-resize touch-none"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        e.currentTarget.setPointerCapture?.(e.pointerId);
        sizing.current = { a, day, start: minutesOf(a.startAt!), end: null };
      }}
      onPointerMove={(e) => {
        const s = sizing.current;
        const column = e.currentTarget.closest('[data-day]');
        if (!s || !column) return;
        s.end = Math.max(s.start + 15, minutesIn(column, e.clientY, hourPx));
        show(s.day, s.start, s.end);
      }}
      onPointerUp={() => {
        const s = sizing.current;
        stop();
        // O clique que vem depois de soltar não abre a atividade.
        skipClick.current = true;
        setTimeout(() => (skipClick.current = false));
        if (s?.end && s.end - s.start !== durationOf(s.a)) onResize(s.a, s.end - s.start);
      }}
      onPointerCancel={stop}
    />
  );

  return (
    // No celular as sete colunas ficariam com ~44 px: a grade ganha largura mínima e rola também na horizontal dentro da moldura.
    // `relative`: textos ocultos (sr-only, absolutos) dentro da grade ficam presos à moldura em vez de alargar a página.
    <div
      ref={scroller}
      data-scrolling={scrolling || undefined}
      onScroll={onGridScroll}
      className="auto-hide-scrollbar relative h-[max(20rem,calc(100dvh-20rem))] overflow-auto overscroll-contain"
    >
      <div
        className={cn('flex flex-col', multi && 'max-md:min-w-(--grid-min-w)')}
        style={{ ['--grid-min-w' as string]: `calc(2.75rem + ${days.length} * 6.5rem)` } as CSSProperties}
      >
        <div ref={pinned} className="sticky top-0 z-[6] bg-background">
          {/* Linha dos dias sem bordas (desde 29/11/2026): a moldura e as divisórias começam na linha do dia todo. */}
          {multi && (
            <div className="flex border-x border-transparent">
              <div data-gutter className={cn(gutter, stickyGutter, 'text-xs')}>
                {weekNumbers && <span title={`Semana ${weekNumber(days[0])}`}>S{weekNumber(days[0])}</span>}
              </div>
              {days.map((d) => (
                <div
                  key={d}
                  data-today={d === today || undefined}
                  className="flex flex-1 flex-col items-center py-2 text-sm text-muted-foreground"
                >
                  <span>{DOW[dow(d)]}</span>
                  <ShadButton
                    variant={null}
                    aria-current={d === today ? 'date' : undefined}
                    aria-label={`Ver ${longDate(d)}`}
                    className={cn(
                      'inline-flex size-6 min-w-6 items-center justify-center rounded-full p-0 text-base font-normal',
                      d !== today && 'text-foreground hover:bg-muted',
                    )}
                    onClick={() => onDay(d)}
                  >
                    {Number(d.slice(8, 10))}
                  </ShadButton>
                </div>
              ))}
            </div>
          )}
          <div className="flex border border-border">
            <div className={cn(gutter, stickyGutter, 'text-xs')}>Dia todo</div>
            {days.map((d) => {
              const allDay = (byDay.get(d) ?? []).filter((a) => !isTimed(a));
              return (
                <div
                  key={d}
                  className={cn(
                    'flex min-h-11 min-w-0 flex-1 flex-col gap-1 border-l border-border p-1',
                    multi && isWeekend(d) && weekendTint,
                  )}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const x = drag.current;
                    stop();
                    if (x && !isTimed(x.a)) onReschedule(x.a, { dueDate: d });
                  }}
                >
                  {holidays.get(d)?.map((name) => (
                    <Tooltip key={name} content={`Feriado: ${name}`}>
                      <span className={holidayChip}>{name}</span>
                    </Tooltip>
                  ))}
                  {allDay.slice(0, 4).map((a) => (
                    <Tooltip key={a.id} content={`${ACTIVITY_TYPE_LABEL[a.type]}: ${a.title}`}>
                      <ShadButton
                        variant={null}
                        draggable={canMove(a)}
                        onDragStart={() => (drag.current = { a, offsetMin: 0 })}
                        onDragEnd={stop}
                        onContextMenu={(e) => onMenu(e, a)}
                        className={cn(chipPill, a.status !== 'OPEN' && strike)}
                        style={{ ['--type-color' as string]: TYPE_COLOR[a.type] } as CSSProperties}
                        onClick={() => onOpen(a.id)}
                      >
                        <span className={activityTitle}>{a.title}</span>
                        {statusNote(a)}
                      </ShadButton>
                    </Tooltip>
                  ))}
                  {allDay.length > 4 && (
                    <Link
                      to={dayListHref(d)}
                      className="block truncate text-xs text-primary-action hover:underline"
                      aria-label={`Ver mais ${plural(allDay.length - 4, 'atividade', 'atividades')} de ${longDate(d)}`}
                    >
                      + {plural(allDay.length - 4, 'atividade', 'atividades')}
                    </Link>
                  )}
                </div>
              );
            })}
          </div>
        </div>
        {/* As 24 horas rolam abaixo das linhas presas dos dias e do dia todo. */}
        <div ref={hours} className="relative border-x border-b border-border">
          <div className="relative flex" style={{ height: 24 * hourPx }}>
            <div className={cn(gutter, stickyGutter, 'p-0')}>
              {Array.from({ length: 24 }, (_, h) => (
                <div
                  key={h}
                  className="absolute inset-x-0 -translate-y-1/2 text-sm text-muted-foreground"
                  style={{ top: h * hourPx }}
                >
                  {/* A hora cheia dá lugar ao horário atual quando os dois se cobririam. */}
                  {h && !(days.includes(today) && Math.abs((nowMin / 60 - h) * hourPx) < 16)
                    ? `${String(h).padStart(2, '0')}:00`
                    : ''}
                </div>
              ))}
              {days.includes(today) && (
                <div
                  className="absolute inset-x-0 -translate-y-1/2 text-sm font-medium text-foreground tabular"
                  style={{ top: (nowMin / 60) * hourPx }}
                  aria-hidden
                >
                  {clockOf(nowMin)}
                </div>
              )}
            </div>
            {days.map((d) => (
              <div
                key={d}
                data-day={d}
                className={cn(
                  'relative min-w-0 flex-1 border-l border-border select-none',
                  multi && isWeekend(d) && weekendTint,
                )}
                onDragOver={(e) => dragOverColumn(e, d)}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setPreview(null);
                }}
                onDrop={(e) => dropOnColumn(e, d)}
                onPointerDown={(e) => selectColumn.onPointerDown(e, d)}
                onPointerMove={selectColumn.onPointerMove}
                onPointerUp={selectColumn.onPointerUp}
                onPointerCancel={stop}
                onDoubleClick={(e) => {
                  if (e.target === e.currentTarget) onCreate?.(d, clockOf(minutesAt(e, hourPx)));
                }}
              >
                {Array.from({ length: 24 }, (_, h) => (
                  <div
                    key={h}
                    className="pointer-events-none absolute inset-x-0 border-t border-border"
                    style={{ top: h * hourPx }}
                  />
                ))}
                {d === today && (
                  <div
                    className="pointer-events-none absolute inset-x-0 z-[2] border-t border-foreground"
                    style={{ top: (nowMin / 60) * hourPx }}
                    aria-hidden
                  >
                    <span className="absolute -top-1 -left-1 size-[7px] rounded-full bg-foreground" />
                  </div>
                )}
                {layoutDay(hourlyByDay.get(d)!.visible, hourPx).map((p) => (
                  <Tooltip
                    key={p.a.id}
                    content={`${ACTIVITY_TYPE_LABEL[p.a.type]}: ${p.a.title} — ${whenLabel(p.a)}`}
                  >
                    <ShadButton
                      variant={null}
                      draggable={canMove(p.a)}
                      onDragStart={(e) => {
                        // Puxar a borda de baixo muda a duração, não o horário.
                        if (sizing.current) {
                          e.preventDefault();
                          return;
                        }
                        const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                        drag.current = { a: p.a, offsetMin: ((e.clientY - rect.top) / hourPx) * 60 };
                      }}
                      onDragEnd={stop}
                      onContextMenu={(e) => onMenu(e, p.a)}
                      onClick={() => {
                        if (!skipClick.current) onOpen(p.a.id);
                      }}
                      className={cn(
                        'absolute z-[1] flex flex-col items-stretch justify-start overflow-hidden text-left whitespace-normal hover:z-[3] focus-visible:z-[3]',
                        chipHover,
                        typeTint,
                        // 16 px: a de meia hora vira pílula e a mais alta continua um cartão.
                        'rounded-[16px]! px-2.5 py-1 text-xs text-foreground',
                        hasEnded(p.a) && ended,
                        p.a.status !== 'OPEN' && strike,
                      )}
                      style={
                        {
                          top: p.top,
                          height: p.height,
                          left: `calc(${(p.col / p.cols) * 100}% + 2px)`,
                          width: `calc(${100 / p.cols}% - 4px)`,
                          ['--type-color' as string]: TYPE_COLOR[p.a.type],
                        } as CSSProperties
                      }
                    >
                      {/* Com altura para duas linhas, o título que não cabe ao lado da hora desce e usa a largura toda. */}
                      <span
                        className={cn(
                          'flex w-full min-w-0 items-center gap-1 whitespace-nowrap',
                          p.height >= 40 && 'flex-wrap gap-y-0.5',
                        )}
                      >
                        <ActivityTime a={p.a} /> <span className={activityTitle}>{p.a.title}</span>
                      </span>
                      {statusNote(p.a)}
                      {canMove(p.a) && canResize(p.a) && sizeHandle(p.a, d)}
                    </ShadButton>
                  </Tooltip>
                ))}
                {hourlyByDay.get(d)!.overflow.map(({ hour, count }) => (
                  <Link
                    key={hour}
                    to={dayListHref(d)}
                    className="absolute inset-x-1 z-[4] truncate bg-background px-1 text-xs text-primary-action hover:underline"
                    style={{ top: (hour + 1) * hourPx - 20 }}
                    aria-label={`Ver mais ${plural(count, 'atividade', 'atividades')} de ${longDate(d)}, às ${hour}:00`}
                  >
                    + {plural(count, 'atividade', 'atividades')}
                  </Link>
                ))}
                {preview?.day === d && (
                  <div
                    data-preview=""
                    aria-hidden
                    className="pointer-events-none absolute inset-x-0.5 z-[5] overflow-hidden rounded-[16px] border border-dashed border-primary-action bg-primary-action/10 px-2.5 py-0.5 text-xs text-foreground tabular"
                    style={{
                      top: (preview.start / 60) * hourPx,
                      height: Math.max(22, ((preview.end - preview.start) / 60) * hourPx),
                    }}
                  >
                    {clockOf(preview.start)} – {clockOf(preview.end)}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function MonthGrid({
  date,
  byDay,
  holidays,
  weekends,
  weekNumbers,
  onOpen,
  onMenu,
  onDay,
  onMove,
  onCreate,
}: {
  date: string;
  byDay: Map<string, Activity[]>;
  holidays: Holidays;
  weekends: boolean;
  weekNumbers: boolean;
  onOpen: (id: string) => void;
  onMenu: OpenMenu;
  onDay: (d: string) => void;
  onMove: (a: Activity, day: string) => void;
  onCreate?: (date: string) => void;
}) {
  const canMove = useCanMove();
  const dayListHref = useDayListHref();
  const { from: start, to: end } = rangeOf('month', date);
  const count = Math.round((d0(end).getTime() - d0(start).getTime()) / 86400000) + 1;
  const days = Array.from({ length: count }, (_, i) => addDaysIso(start, i)).filter(
    (d) => weekends || !isWeekend(d),
  );
  const perWeek = weekends ? 7 : 5;
  const month = date.slice(0, 7);
  const today = todayIso();
  const drag = useRef<Activity | null>(null);
  return (
    <div
      className={cn(
        'grid overflow-hidden',
        weekends ? 'grid-cols-[repeat(7,minmax(0,1fr))]' : 'grid-cols-[repeat(5,minmax(0,1fr))]',
      )}
    >
      {/* Os dias da semana só têm a linha de baixo; a moldura começa nos dias do mês (31/12/2026). */}
      {days.slice(0, perWeek).map((d) => (
        <div
          key={d}
          className="mt-0 border-b border-border p-2 text-center text-sm font-medium text-muted-foreground"
        >
          {DOW[dow(d)]}
        </div>
      ))}
      {days.map((d, i) => {
        const list = byDay.get(d) ?? [];
        const holiday = holidays.get(d)?.join(', ');
        return (
          // Altura fixa, com ou sem atividades (desde 29/11/2026): exatamente o número do dia (28 px), as 3 atividades
          // (26 px cada) e o "+ N atividades" (16 px), com 4 px entre eles, 4 px de padding em cima e embaixo e a borda de
          // 1 px: 4 + 28 + 4 × 4 + 3 × 26 + 16 + 4 + 1 = 147 px.
          <div
            key={d}
            className={cn(
              'flex h-[147px] min-w-0 flex-col gap-1 overflow-hidden border-r border-b border-border p-1 max-sm:h-auto max-sm:min-h-16 max-sm:items-center',
              i % perWeek === 0 && 'border-l',
              isWeekend(d) && weekendTint,
              d.slice(0, 7) !== month && 'bg-muted/40',
            )}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const a = drag.current;
              drag.current = null;
              if (a && a.dueDate !== d) onMove(a, d);
            }}
            onDoubleClick={(e) => {
              if (e.target === e.currentTarget) onCreate?.(d);
            }}
          >
            {/* Na linha do dia, a semana (na primeira coluna) e o feriado: a altura da célula não muda. */}
            <div className="flex w-full min-w-0 shrink-0 items-center gap-1 max-sm:justify-center">
              {weekNumbers && i % perWeek === 0 && (
                <span
                  className="shrink-0 px-1 text-xs text-muted-foreground max-sm:hidden"
                  title={`Semana ${weekNumber(d)}`}
                >
                  S{weekNumber(d)}
                </span>
              )}
              {holiday && (
                <Tooltip content={`Feriado: ${holiday}`}>
                  <span className={cn(holidayChip, 'max-sm:hidden')}>{holiday}</span>
                </Tooltip>
              )}
              <ShadButton
                variant="ghost"
                size="icon-sm"
                className="no-fill size-7 min-w-7 shrink-0 rounded-full p-0 sm:ml-auto"
                onClick={() => onDay(d)}
                aria-current={d === today ? 'date' : undefined}
                aria-label={`Ver ${longDate(d)}`}
              >
                {Number(d.slice(8, 10))}
              </ShadButton>
            </div>
            {/* No celular a célula tem ~50 px: em vez das pílulas ilegíveis, um ponto por atividade (cor do tipo) que abre
                a lista do dia. */}
            {list.length > 0 && (
              <Link
                to={dayListHref(d)}
                className="flex min-h-6 w-full flex-wrap items-center justify-center gap-1 rounded-sm sm:hidden"
                aria-label={`Ver ${plural(list.length, 'atividade', 'atividades')} de ${longDate(d)}`}
              >
                {list.slice(0, 3).map((a) => (
                  <span
                    key={a.id}
                    aria-hidden
                    className={cn(
                      'size-2 shrink-0 rounded-full bg-[var(--type-color)]',
                      a.status !== 'OPEN' && 'opacity-40',
                    )}
                    style={{ ['--type-color' as string]: TYPE_COLOR[a.type] } as CSSProperties}
                  />
                ))}
                {list.length > 3 && (
                  <span aria-hidden className="text-[11px] leading-none text-muted-foreground">
                    +{list.length - 3}
                  </span>
                )}
              </Link>
            )}
            {list.slice(0, MONTH_DAY_MAX).map((a) => (
              <Tooltip key={a.id} content={`${ACTIVITY_TYPE_LABEL[a.type]}: ${a.title}`}>
                <ShadButton
                  variant={null}
                  draggable={canMove(a)}
                  onDragStart={() => (drag.current = a)}
                  onContextMenu={(e) => onMenu(e, a)}
                  className={cn(
                    chipPill,
                    'h-6.5 shrink-0 max-sm:hidden',
                    hasEnded(a) && ended,
                    a.status !== 'OPEN' && strike,
                  )}
                  style={{ ['--type-color' as string]: TYPE_COLOR[a.type] } as CSSProperties}
                  onClick={() => onOpen(a.id)}
                >
                  {isTimed(a) && (
                    <>
                      <ActivityTime a={a} />{' '}
                    </>
                  )}
                  <span className={activityTitle}>{a.title}</span>
                  {statusNote(a)}
                </ShadButton>
              </Tooltip>
            ))}
            {list.length > MONTH_DAY_MAX && (
              <Link
                to={dayListHref(d)}
                className="block truncate text-xs text-primary-action hover:underline max-sm:hidden"
                aria-label={`Ver mais ${plural(list.length - MONTH_DAY_MAX, 'atividade', 'atividades')} de ${longDate(d)}`}
              >
                + {plural(list.length - MONTH_DAY_MAX, 'atividade', 'atividades')}
              </Link>
            )}
          </div>
        );
      })}
    </div>
  );
}

function ListView({
  items,
  onOpen,
  adaptive,
}: {
  items: Activity[];
  onOpen: (id: string) => void;
  /** Colunas pela largura do bloco, no Início. */
  adaptive: boolean;
}) {
  // Mesma paginação da lista de Processos (30, 60 ou 100 por página). O período já vem inteiro da API, então a página é
  // recortada aqui; filtros e período novos remontam a lista (key no pai) e voltam à primeira página.
  const [params, setParams] = useSearchParams();
  const rawSize = Number(params.get('calendar.size'));
  const pageSize = [30, 60, 100].includes(rawSize) ? rawSize : DEFAULT_PAGE_SIZE;
  const rawPage = Number(params.get('calendar.page'));
  const page =
    Number.isSafeInteger(rawPage) && rawPage > 0
      ? Math.min(rawPage, Math.max(1, Math.ceil(items.length / pageSize)))
      : 1;
  const update = (next: number, size = pageSize) =>
    setParams(
      (previous) => {
        const copy = new URLSearchParams(previous);
        if (next === 1) copy.delete('calendar.page');
        else copy.set('calendar.page', String(next));
        if (size === DEFAULT_PAGE_SIZE) copy.delete('calendar.size');
        else copy.set('calendar.size', String(size));
        return copy;
      },
      { replace: true },
    );
  if (!items.length)
    return <EmptyState compact filtered illustration="calendar" title="Nenhuma atividade encontrada" />;
  const pageItems = items.slice((page - 1) * pageSize, page * pageSize);
  return (
    <div className="flex flex-col [&_.transition-opacity_[class~='group/avatar']]:border-2 [&_.transition-opacity_[class~='group/avatar']]:border-background [&_.transition-opacity_[class~='group/avatar']]:font-normal [&_.size-8_[data-slot=avatar-fallback]]:text-xs!">
      {/* Uma lista só, sem os separadores de dia (10/12/2026): a data já aparece em cada linha. */}
      <ActivityBulkScope items={items}>
        <ActivityList plain embedded header adaptive={adaptive} items={pageItems} onOpen={onOpen} />
      </ActivityBulkScope>
      <Pagination
        page={page}
        pageSize={pageSize}
        total={items.length}
        onPage={update}
        onPageSize={(size) => update(1, size)}
      />
    </div>
  );
}
