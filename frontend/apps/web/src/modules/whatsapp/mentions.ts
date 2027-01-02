import { WORD_END } from '@orvya/shared/whatsapp';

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

/**
 * Separa o texto nos trechos que marcam alguém. O nome mais comprido vale antes: "@Ana Maria" não é a Ana. Vale só a palavra
 * inteira, como no servidor: a @ de um e-mail e o nome que apenas começa igual não marcam ninguém.
 */
export function splitMentions(text: string, tokens: string[]): { text: string; mention: boolean }[] {
  const sorted = [...new Set(tokens)].filter(Boolean).sort((a, b) => b.length - a.length);
  if (!sorted.length) return [{ text, mention: false }];
  const names = sorted.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const pieces: { text: string; mention: boolean }[] = [];
  let at = 0;
  for (const found of text.matchAll(new RegExp(`(?:${names})(?![\\p{L}\\p{N}])`, 'gu'))) {
    // A conferência do que vem antes fica no código porque o Safari antigo não lê `(?<!…)`.
    if (WORD_END.test(text.slice(Math.max(0, found.index - 2), found.index))) continue;
    pieces.push({ text: text.slice(at, found.index), mention: false }, { text: found[0], mention: true });
    at = found.index + found[0].length;
  }
  return [...pieces, { text: text.slice(at), mention: false }].filter((piece) => piece.text);
}

/** Quem o texto marca, na ordem em que aparece. */
export function mentionsIn(text: string, people: Mention[]): Mention[] {
  const byToken = new Map(people.map((p) => [`@${p.name}`, p]));
  const found = splitMentions(text, [...byToken.keys()])
    .filter((piece) => piece.mention)
    .map((piece) => byToken.get(piece.text)!);
  return [...new Set(found)];
}
