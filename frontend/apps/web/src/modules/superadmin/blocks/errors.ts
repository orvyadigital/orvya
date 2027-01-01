export interface RecentError {
  /** ISO; vazio quando o registro não trouxe a hora. */
  at: string | null;
  level: string;
  message: string;
  exception?: string | null;
  /** De qual app, no painel dos dois. */
  source?: string;
}
export interface ErrorGroup extends RecentError {
  key: string;
  count: number;
}

const time = (at: string | null) => (at ? new Date(at).getTime() : -Infinity);

/** Do mais novo para o mais antigo, com o mesmo erro numa linha só: a hora é a da última vez. */
export function groupErrors(errors: RecentError[]): ErrorGroup[] {
  const groups = new Map<string, ErrorGroup>();
  for (const error of [...errors].sort((a, b) => time(b.at) - time(a.at))) {
    const key = [error.source, error.level, error.exception, error.message].join('|');
    const group = groups.get(key);
    if (group) group.count += 1;
    else groups.set(key, { ...error, key, count: 1 });
  }
  return [...groups.values()];
}
