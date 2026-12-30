/** Pessoas marcadas com @ num grupo. O texto leva o nome, e o envio diz de quem é cada nome. */

export interface Mention {
  /** Endereço da pessoa, ou `all` para todos. */
  id: string;
  name: string;
}

export const EVERYONE: Mention = { id: 'all', name: 'todos' };

/** A @ que está sendo escrita antes do cursor: no começo ou depois de um espaço, e por até três palavras. */
export function findMention(
  text: string,
  caret: number,
): { query: string; start: number; end: number } | null {
  const found = /(?:^|[\s(])@([^\s@]*(?: [^\s@]+){0,2})$/.exec(text.slice(0, caret));
  if (!found) return null;
  return { query: found[1], start: caret - found[1].length - 1, end: caret };
}

/** Separa o texto nos trechos que marcam alguém. O nome mais comprido vale antes: "@Ana Maria" não é a Ana. */
export function splitMentions(text: string, tokens: string[]): { text: string; mention: boolean }[] {
  const sorted = [...new Set(tokens)].filter(Boolean).sort((a, b) => b.length - a.length);
  if (!sorted.length) return [{ text, mention: false }];
  const pattern = new RegExp(
    `(${sorted.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`,
    'g',
  );
  return text
    .split(pattern)
    .filter(Boolean)
    .map((piece) => ({ text: piece, mention: sorted.includes(piece) }));
}

/** Quem o texto marca, na ordem em que aparece. */
export function mentionsIn(text: string, people: Mention[]): Mention[] {
  const byToken = new Map(people.map((p) => [`@${p.name}`, p]));
  const found = splitMentions(text, [...byToken.keys()])
    .filter((piece) => piece.mention)
    .map((piece) => byToken.get(piece.text)!);
  return [...new Set(found)];
}
