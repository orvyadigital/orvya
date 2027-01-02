import { brasiliaDateTime } from '@/lib/brasilia';
import { addDaysIso, combineDateTime, splitDateTime } from '@/lib/format';
import type { Activity } from '@/modules/activities/api';

/** `days`: de 2 a 9 dias seguidos, a partir da data escolhida. */
export type View = 'list' | 'day' | 'days' | 'week' | 'month';
export const MIN_DAYS = 2;
export const MAX_DAYS = 9;

export const DOW = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const WEEKDAYS = [
  'domingo',
  'segunda-feira',
  'terça-feira',
  'quarta-feira',
  'quinta-feira',
  'sexta-feira',
  'sábado',
];
export const MONTHS = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];

export const d0 = (iso: string) => new Date(`${iso}T00:00:00Z`);
export const dow = (iso: string) => d0(iso).getUTCDay();
export const isWeekend = (iso: string) => dow(iso) === 0 || dow(iso) === 6;
export const startOfWeek = (iso: string) => addDaysIso(iso, -dow(iso));
export const startOfMonth = (iso: string) => `${iso.slice(0, 8)}01`;
export const endOfMonth = (iso: string) => {
  const d = d0(iso);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
};
export const addMonths = (iso: string, n: number) => {
  const d = d0(startOfMonth(iso));
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1)).toISOString().slice(0, 10);
};
export const longDate = (iso: string) =>
  `${Number(iso.slice(8, 10))} de ${MONTHS[Number(iso.slice(5, 7)) - 1]} de ${iso.slice(0, 4)}`;
export const fullDate = (iso: string) => `${WEEKDAYS[dow(iso)]}, ${longDate(iso)}`;
export const shortDate = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** Semana do ano (ISO 8601), pela quinta-feira da linha: a semana da agenda começa no domingo. */
export function weekNumber(iso: string) {
  const thursday = d0(addDaysIso(startOfWeek(iso), 4));
  const firstDay = Date.UTC(thursday.getUTCFullYear(), 0, 1);
  return Math.floor((thursday.getTime() - firstDay) / 86_400_000 / 7) + 1;
}

/** Anda `n` dias visíveis: com os fins de semana ocultos, eles não contam. */
export function shiftDays(iso: string, n: number, weekends: boolean) {
  if (weekends) return addDaysIso(iso, n);
  let day = iso;
  for (let left = Math.abs(n); left > 0;) {
    day = addDaysIso(day, Math.sign(n));
    if (!isWeekend(day)) left -= 1;
  }
  return day;
}

/** Dias mostrados na grade de horários. Um fim de semana aberto como dia único aparece mesmo com eles ocultos. */
export function visibleDays(view: View, date: string, count: number, weekends: boolean): string[] {
  if (view === 'day') return [date];
  if (view === 'days') {
    const first = weekends || !isWeekend(date) ? date : shiftDays(date, 1, false);
    return Array.from({ length: count }, (_, i) => shiftDays(first, i, weekends));
  }
  const start = startOfWeek(date);
  return Array.from({ length: 7 }, (_, i) => addDaysIso(start, i)).filter((d) => weekends || !isWeekend(d));
}

/** Período consultado. O fim de semana oculto continua dentro dele, para a tela avisar do que ficou escondido. */
export function rangeOf(view: View, date: string, count = 7, weekends = true) {
  if (view === 'day') return { from: date, to: date };
  if (view === 'days') return { from: date, to: visibleDays(view, date, count, weekends).at(-1)! };
  if (view === 'week') return { from: startOfWeek(date), to: addDaysIso(startOfWeek(date), 6) };
  if (view === 'month')
    return { from: startOfWeek(startOfMonth(date)), to: addDaysIso(startOfWeek(endOfMonth(date)), 6) };
  return { from: startOfMonth(date), to: endOfMonth(date) };
}

/** Minutos desde a meia-noite (SP) de um instante. */
export const minutesOf = (iso: string) => {
  const [hours, minutes] = splitDateTime(iso).time.split(':').map(Number);
  return hours * 60 + minutes;
};
export const nowMinutes = () => minutesOf(new Date().toISOString());
/** "HH:mm" de uma quantidade de minutos desde a meia-noite. */
export const clockOf = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
export const spInstant = (dateIso: string, minutes: number) => combineDateTime(dateIso, clockOf(minutes));
export const addMinutes = (instant: string, minutes: number) =>
  new Date(new Date(instant).getTime() + minutes * 60_000).toISOString();

export const isTimed = (a: Activity) =>
  (a.type === 'EVENT' || a.type === 'HEARING') && !!a.startAt && !a.allDay;
/** Com horário, o dia é o do fuso da pessoa; sem horário, a data gravada. */
export const dayOf = (a: Activity) => (isTimed(a) ? splitDateTime(a.startAt).date : a.dueDate);
/** Começa no período ou, começada antes, ainda não tinha terminado quando ele começou. */
export function inPeriod(a: Activity, { from, to }: { from: string; to: string }) {
  const day = dayOf(a);
  if (!day || day > to) return false;
  // No dia inteiro, o término é o último dia, em Brasília; com hora, o que termina à meia-noite não ocupa o dia seguinte.
  const end = a.allDay && a.endAt ? brasiliaDateTime(a.endAt) : splitDateTime(a.endAt);
  return day >= from || end.date > from || (end.date === from && (a.allDay || end.time !== '00:00'));
}
/** Duração em minutos; sem término, a atividade ocupa uma hora na grade. */
export const durationOf = (a: Activity) =>
  a.startAt && a.endAt
    ? Math.round((new Date(a.endAt).getTime() - new Date(a.startAt).getTime()) / 60_000)
    : 60;
/** Evento ou audiência que já terminou. Tarefa e prazo ficam de fora: vencidos, pedem atenção. */
export const hasEnded = (a: Activity) =>
  isTimed(a) && new Date(addMinutes(a.startAt!, durationOf(a))).getTime() < Date.now();
