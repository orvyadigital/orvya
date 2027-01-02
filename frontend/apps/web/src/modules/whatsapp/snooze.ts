import { fold } from './format';

/** Adiar uma conversa: as opções prontas e a data escrita pela pessoa, no horário do aparelho, como as horas da conversa. */
export interface SnoozeOption {
  label: string;
  at: Date;
}

/** Hora das opções que caem em outro dia. */
const MORNING = 9;
const DAYS = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'];

const at = (base: Date, days: number, hours = MORNING, minutes = 0) =>
  new Date(base.getFullYear(), base.getMonth(), base.getDate() + days, hours, minutes);

/** O mesmo dia, meses à frente. Sem esse dia no mês, o último dele: de 31/01, um mês é 28/02. */
const inMonths = (now: Date, months: number) => {
  const last = new Date(now.getFullYear(), now.getMonth() + months + 1, 0).getDate();
  return new Date(now.getFullYear(), now.getMonth() + months, Math.min(now.getDate(), last), MORNING);
};

/** Dias até a próxima vez daquele dia da semana, nunca hoje. */
const until = (now: Date, weekday: number) => (weekday - now.getDay() + 7) % 7 || 7;

export const snoozeOptions = (now = new Date()): SnoozeOption[] => [
  { label: 'Daqui a 3 horas', at: new Date(now.getTime() + 3 * 3_600_000) },
  { label: 'Amanhã', at: at(now, 1) },
  { label: 'Segunda-feira', at: at(now, until(now, 1)) },
  { label: 'Em uma semana', at: at(now, 7) },
  { label: 'Em um mês', at: inMonths(now, 1) },
];

/** "2 horas", "30 min", "3 dias", "amanhã 14h", "sexta", "15/01 às 10:30" ou "16h"; `null` se não der para entender. */
export function parseSnooze(text: string, now = new Date()): Date | null {
  const value = fold(text)
    .trim()
    .replace(/^(daqui a|em|na|no|ate) /, '');
  if (!value) return null;
  const amount = /^(\d{1,3}|uma?) ?(min|minutos?|h|horas?|dias?|semanas?|mes|meses)$/.exec(value);
  // "16h" é a hora do dia; "2 horas", o prazo.
  if (amount && !/^\d+ ?h$/.test(value)) {
    const n = Number(amount[1]) || 1;
    const unit = amount[2]!;
    const date = unit.startsWith('min')
      ? new Date(now.getTime() + n * 60_000)
      : unit.startsWith('h')
        ? new Date(now.getTime() + n * 3_600_000)
        : unit.startsWith('mes')
          ? inMonths(now, n)
          : at(now, unit.startsWith('semana') ? n * 7 : n);
    return future(date, now);
  }
  const parts = /^(.*?)(?:(?:^| )(?:as |a )?(\d{1,2})(?:[h:](\d{2})?)h?)?$/.exec(value);
  if (!parts) return null;
  const day = parts[1]!.trim();
  const hours = parts[2] === undefined ? undefined : Number(parts[2]);
  const minutes = Number(parts[3] ?? 0);
  if ((hours ?? 0) > 23 || minutes > 59) return null;
  if (!day) {
    if (hours === undefined) return null;
    const today = at(now, 0, hours, minutes);
    return today > now ? today : at(now, 1, hours, minutes);
  }
  if (day === 'hoje') return hours === undefined ? null : future(at(now, 0, hours, minutes), now);
  if (day === 'amanha') return at(now, 1, hours, minutes);
  const weekday = DAYS.indexOf(day.replace(/-?feira$/, '').trim());
  if (weekday >= 0) return at(now, until(now, weekday), hours, minutes);
  const date = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?$/.exec(day);
  if (!date) return null;
  const [d, m] = [Number(date[1]), Number(date[2])];
  const typed = date[3] ? Number(date[3].length === 2 ? `20${date[3]}` : date[3]) : null;
  const build = (year: number) => new Date(year, m - 1, d, hours ?? MORNING, minutes);
  let result = build(typed ?? now.getFullYear());
  if (typed === null && result <= now) result = build(now.getFullYear() + 1);
  // 31/02 viraria 3 de março.
  return result.getDate() === d && result.getMonth() === m - 1 ? future(result, now) : null;
}

/** O servidor aceita até um ano. */
function future(date: Date, now: Date): Date | null {
  const limit = new Date(now.getFullYear() + 1, now.getMonth(), now.getDate());
  return date > now && date <= limit ? date : null;
}

/** "hoje às 16:00", "amanhã às 09:00" ou "seg., 4 de jan. às 09:00". */
export function snoozeTime(value: Date | string, now = new Date()): string {
  const date = new Date(value);
  const days = Math.round((at(date, 0, 0).getTime() - at(now, 0, 0).getTime()) / 86_400_000);
  const day =
    days === 0
      ? 'hoje'
      : days === 1
        ? 'amanhã'
        : date.toLocaleDateString('pt-BR', {
            weekday: 'short',
            day: 'numeric',
            month: 'short',
            ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
          });
  return `${day} às ${date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
}
