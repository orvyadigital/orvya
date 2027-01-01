/** Um registro de qualquer um dos apps, com a data que ordena a lista conjunta. */
export interface Dated {
  /** ISO, com ou sem horário; vazio vai para o fim. */
  sortAt: string | null;
}
export interface Source<T> {
  rows: T[];
  hasMore: boolean;
}
const time = (v: string | null) =>
  v ? new Date(v.length === 10 ? `${v}T12:00:00Z` : v).getTime() : -Infinity;

/**
 * Junta listas que já vêm da mais nova para a mais antiga. Só mostra até onde todas as que têm mais páginas foram lidas: um
 * item além disso poderia ficar acima de outro que ainda não chegou.
 */
export function mergeByDate<T extends Dated>(sources: Source<T>[]): T[] {
  const limit = Math.max(
    -Infinity,
    ...sources.filter((s) => s.hasMore && s.rows.length).map((s) => time(s.rows[s.rows.length - 1].sortAt)),
  );
  return sources
    .flatMap((s) => s.rows)
    .filter((row) => time(row.sortAt) >= limit)
    .sort((a, b) => time(b.sortAt) - time(a.sortAt));
}
