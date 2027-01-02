import { fold, WORD_END } from '@orvya/shared/whatsapp';

/** Pessoas marcadas com @ num grupo. O texto leva o nome, e o envio diz de quem é cada nome. As mesmas regras do web. */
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
  return found && { query: found[1], start: caret - found[1].length - 1, end: caret };
}

/** Quem combina com o que vem depois da @. */
export function matchMentions<T extends Mention>(people: T[], query: string): T[] {
  const term = fold(query.trim());
  return people.filter(({ name }) => fold(name).replace(/^~/, '').includes(term)).slice(0, 50);
}

/**
 * Separa o texto nos trechos que marcam alguém. O nome mais comprido vale antes: "@Ana Maria" não é a Ana. Vale só a palavra
 * inteira, como no servidor: a @ de um e-mail e o nome que apenas começa igual não marcam ninguém.
 */
export function splitMentions(text: string, tokens: string[]): { text: string; mention: boolean }[] {
  const sorted = [...new Set(tokens)].filter(Boolean).sort((a, b) => b.length - a.length);
  if (!sorted.length) return [{ text, mention: false }];
  const names = sorted.map((token) => token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const pieces: { text: string; mention: boolean }[] = [];
  let at = 0;
  for (const found of text.matchAll(new RegExp(`(?:${names})(?![\\p{L}\\p{N}])`, 'gu'))) {
    if (WORD_END.test(text.slice(Math.max(0, found.index - 2), found.index))) continue;
    pieces.push({ text: text.slice(at, found.index), mention: false }, { text: found[0], mention: true });
    at = found.index + found[0].length;
  }
  return [...pieces, { text: text.slice(at), mention: false }].filter((piece) => piece.text);
}

/** Quem o texto marca, na ordem em que aparece. */
export function mentionsIn(text: string, people: Mention[]): Mention[] {
  const byToken = new Map(people.map((person) => [`@${person.name}`, person]));
  const found = splitMentions(text, [...byToken.keys()])
    .filter(({ mention }) => mention)
    .map((piece) => byToken.get(piece.text)!);
  return [...new Set(found)];
}
