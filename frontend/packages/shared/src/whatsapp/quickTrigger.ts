import { fold } from './format';

/** "/" no começo da mensagem ou depois de um espaço. Datas (12/03) e endereços (https://) não abrem a lista. */
const TRIGGER = /(?:^|\s)\/([^\s/]{0,25})$/u;

interface Reply {
  shortcut: string | null;
  name: string;
  body: string;
}

export interface Slash {
  query: string;
  /** Posição da "/" e do cursor no texto. */
  start: number;
  end: number;
}

export function findSlash(text: string, caret: number): Slash | null {
  const found = TRIGGER.exec(text.slice(0, caret));
  return found ? { query: found[1], start: caret - found[1].length - 1, end: caret } : null;
}

/** Primeiro as que começam pelo atalho digitado, depois as que têm o termo no atalho, no nome e no texto. */
export function matchReplies<T extends Reply>(replies: T[], query: string): T[] {
  const term = fold(query);
  if (!term) return replies;
  const rank = (r: Reply) => {
    const shortcut = fold(r.shortcut ?? '');
    if (shortcut.startsWith(term)) return 0;
    if (shortcut.includes(term)) return 1;
    if (fold(r.name).includes(term)) return 2;
    return fold(r.body).includes(term) ? 3 : 4;
  };
  return replies
    .map((reply, order) => ({ reply, order, rank: rank(reply) }))
    .filter((x) => x.rank < 4)
    .sort((a, b) => a.rank - b.rank || a.order - b.order)
    .map((x) => x.reply);
}
