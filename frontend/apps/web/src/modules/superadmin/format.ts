import { addDaysIso, date } from '@/lib/format';

// Rótulos e formatações comuns às telas do painel.

export const CYCLE_OPTIONS = [
  { value: 'MONTHLY', label: 'Mensal' },
  { value: 'YEARLY', label: 'Anual' },
];

export const cycleLabel = (cycle?: string | null) => (cycle === 'YEARLY' ? 'Anual' : 'Mensal');

/** Mudança agendada da assinatura: o plano que vai valer, o ciclo quando ele também muda e a data (vazio sem mudança). */
export function scheduledChange(s: {
  cycle: string;
  pendingPlan: { name: string } | null;
  pendingCycle: string | null;
  pendingChangeAt: string | null;
}) {
  if (!s.pendingPlan) return '';
  const cycle =
    s.pendingCycle && s.pendingCycle !== s.cycle ? ` · ${cycleLabel(s.pendingCycle).toLowerCase()}` : '';
  return `${s.pendingPlan.name}${cycle} em ${date(s.pendingChangeAt)}`;
}

/** Perfis de usuário de escritório. */
export const PROFILE_LABEL: Record<string, string> = {
  COLLABORATOR: 'Colaborador',
  SUPERVISED_LAWYER: 'Adv. supervisionado',
  AUTONOMOUS_LAWYER: 'Adv. com autonomia',
  COORDINATOR: 'Coordenador',
};

/** Navegador, pelo identificador que ele envia. */
export const browserName = (ua: string) =>
  /Edg\//.test(ua)
    ? 'Edge'
    : /Chrome\//.test(ua)
      ? 'Chrome'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Safari\//.test(ua)
          ? 'Safari'
          : 'Navegador';

/** Sistema, pelo mesmo identificador (vazio se ele não diz). O iPhone se apresenta "like Mac OS X": vem antes do macOS. */
export const systemName = (ua: string) =>
  /Windows/.test(ua)
    ? 'Windows'
    : /Android/.test(ua)
      ? 'Android'
      : /iPhone|iPad/.test(ua)
        ? 'iOS'
        : /Mac OS/.test(ua)
          ? 'macOS'
          : /Linux/.test(ua)
            ? 'Linux'
            : '';

/** Valor para `<input type="datetime-local">` no fuso do navegador. */
export function localDateTime(value: string | null | undefined) {
  if (!value) return '';
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

/** Dia (aaaa-mm-dd) de hoje ou de `daysAgo` dias atrás em Brasília, o fuso em que o servidor conta os períodos do painel. */
export const platformDay = (daysAgo = 0) =>
  addDaysIso(
    new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date()),
    -daysAgo,
  );

/** `2026-03` → `mar/26`. */
export function monthLabel(ym: string) {
  const [year, month] = ym.split('-');
  const names = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  return `${names[Number(month) - 1] ?? month}/${year?.slice(2)}`;
}

/** Período de um filtro: "01/11/2026 a 30/11/2026", "a partir de …" ou "até …" (vazio sem datas). */
export const periodText = (from?: string, to?: string) =>
  from && to
    ? `${date(from)} a ${date(to)}`
    : from
      ? `a partir de ${date(from)}`
      : to
        ? `até ${date(to)}`
        : '';

export const pct = (value: number | null | undefined) =>
  `${Number(value ?? 0).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
