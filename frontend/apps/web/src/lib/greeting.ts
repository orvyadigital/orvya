import { useMe } from '@/lib/auth';
import { todayIso } from '@/lib/format';

/** "qui., 24 de dezembro" ou, com o dia por extenso, "quinta-feira, 24 de dezembro". */
export const dayLabel = (iso: string, weekday: 'short' | 'long' = 'short') =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString('pt-BR', {
    weekday,
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });

export type DayPart = 'morning' | 'afternoon' | 'night';
const GREETING: Record<DayPart, string> = {
  morning: 'Bom dia',
  afternoon: 'Boa tarde',
  night: 'Boa noite',
};
/** Pelo horário local: dia até 12h, tarde até 18h, noite no restante. */
const dayPart = (hour = new Date().getHours()): DayPart =>
  hour >= 5 && hour < 12 ? 'morning' : hour >= 12 && hour < 18 ? 'afternoon' : 'night';

/** A saudação do Início ("Bom dia, Ana") e o dia por extenso, com a primeira letra maiúscula. */
export function useGreeting() {
  const { user } = useMe();
  const part = dayPart();
  const today = dayLabel(todayIso(), 'long');
  return {
    part,
    text: `${GREETING[part]}, ${(user.nickname || user.name).split(/\s+/)[0]}`,
    today: today.charAt(0).toUpperCase() + today.slice(1),
  };
}
