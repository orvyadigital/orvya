import { combineDateTime, date, isCivilDate, splitDateTime } from './format';

// O servidor opera no horário de Brasília (-03:00 fixo): é nele que lê a data e a hora sem fuso (registro e andamento
// manual) e que marca o início do evento de dia inteiro. A tela mostra e recebe no fuso da pessoa.

/** Instante → data e hora de Brasília. */
export function brasiliaDateTime(iso: string): { date: string; time: string } {
  const local = new Date(Date.parse(iso) - 3 * 3_600_000).toISOString();
  return { date: local.slice(0, 10), time: local.slice(11, 16) };
}

/** Data e hora digitadas no fuso da pessoa → as de Brasília. Sem hora, vale o dia, o mesmo em qualquer fuso. */
export const toBrasilia = (day: string, time: string): { date: string; time: string | null } =>
  time ? brasiliaDateTime(combineDateTime(day, time)) : { date: day, time: null };

/** Data e hora do andamento no fuso da pessoa. Gravado à meia-noite de Brasília, ele não tem hora: vale o dia gravado. */
export function movementClock(occurredAt: string): { date: string; time: string } {
  const recorded = brasiliaDateTime(occurredAt);
  return recorded.time === '00:00' ? { date: recorded.date, time: '' } : splitDateTime(occurredAt);
}

/** "10/12/2026, 14:30", ou só o dia quando o andamento não tem hora. */
export function movementWhen(occurredAt: string): string {
  const clock = movementClock(occurredAt);
  return [date(clock.date), clock.time].filter(Boolean).join(', ');
}

/** Início do dia em Brasília: o `startAt` do evento de dia inteiro. */
export function brasiliaDayStart(day: string): string {
  if (!isCivilDate(day)) throw new Error('Data inválida.');
  return `${day}T03:00:00.000Z`;
}
