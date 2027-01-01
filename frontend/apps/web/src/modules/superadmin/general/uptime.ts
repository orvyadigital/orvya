const many = (n: number, one: string, others: string) =>
  `${n.toLocaleString('pt-BR')} ${n === 1 ? one : others}`;

/** Há quanto tempo a máquina está ligada; vazio sem a leitura. */
export function uptime(seconds: number | null) {
  if (!seconds) return null;
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days)
    return hours
      ? `${many(days, 'dia', 'dias')} e ${many(hours, 'hora', 'horas')}`
      : many(days, 'dia', 'dias');
  return hours ? `${many(hours, 'hora', 'horas')} e ${minutes} min` : `${minutes} min`;
}
