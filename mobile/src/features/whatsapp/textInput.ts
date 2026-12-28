import { breakLine, type TextEdit } from '@orvya/shared/whatsapp';

export interface Selection {
  start: number;
  end: number;
}

export const applyEdit = (text: string, { from, to, insert }: TextEdit) =>
  text.slice(0, from) + insert + text.slice(to);

/**
 * Onde o cursor ficou depois de uma digitação. O campo avisa a posição só depois do texto: aqui ela sai da comparação dos
 * dois, a partir do fim, que não mudou.
 */
export function caretAfter(before: string, after: string): number {
  let same = 0;
  while (same < before.length && same < after.length && before.at(-1 - same) === after.at(-1 - same)) same++;
  return after.length - same;
}

/**
 * A tecla de nova linha dentro de uma lista ou citação já começa o próximo item, como no WhatsApp; numa linha vazia, encerra a
 * lista. `null` quando não foi isso que a pessoa digitou.
 */
export function continueList(before: string, after: string): TextEdit | null {
  const caret = caretAfter(before, after);
  if (after.length !== before.length + 1 || after[caret - 1] !== '\n') return null;
  const at = caret - 1;
  if (before.slice(0, at) !== after.slice(0, at)) return null;
  const edit = breakLine(before, at, at);
  return edit.insert === '\n' ? null : edit;
}
