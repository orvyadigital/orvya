import { DATE_IN_TEXT, DEADLINE_IN_TEXT, LONG_DATE_IN_TEXT } from '@orvya/shared';

/** Etiquetas do conteúdo. As de trecho valem pelo fechamento: "<a definir>" num texto importado não é um link. */
const HTML =
  /<\/?(?:p|div|span|br|table|td|tr|ul|ol|li|h[1-6]|script|style)\b|<\/(?:b|strong|em|i|u|s|mark|a|blockquote)>/i;

/** Converte o conteúdo importado em texto e elimina linhas vazias acumuladas. */
export function publicationText(value: string): string {
  let text = value;
  if (HTML.test(text)) {
    const template = document.createElement('template');
    template.innerHTML = text;
    const fragment = template.content;
    fragment.querySelectorAll('script, style, template').forEach((node) => node.remove());
    fragment.querySelectorAll('br').forEach((node) => node.replaceWith('\n'));
    fragment.querySelectorAll('td, th').forEach((node) => node.append(' '));
    fragment
      .querySelectorAll('p, div, tr, li, blockquote, h1, h2, h3, h4, h5, h6')
      .forEach((node) => node.append('\n'));
    text = fragment.textContent ?? '';
  } else if (/&(?:#\d+|#x[\da-f]+|[a-z]+\d*);/i.test(text)) {
    // Texto puro guardado com os sinais escapados ("SILVA &amp; CIA"): só eles mudam.
    const template = document.createElement('template');
    template.innerHTML = text.replace(/</g, '&lt;');
    text = template.content.textContent ?? '';
  }
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n(?:[ \t]*\n)+/g, '\n\n')
    .trim();
}

export type HighlightKind = 'match' | 'deadline' | 'date';
export interface TextSegment {
  text: string;
  kind?: HighlightKind;
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Trechos do texto com os destaques da leitura: o termo pesquisado na lista (`query`) e, com `rules`, os prazos e as
 * datas. Quando dois destaques se sobrepõem, fica o que começa antes (no empate, o termo pesquisado).
 */
export function highlightSegments(
  text: string,
  { query, rules }: { query?: string | null; rules: boolean },
): TextSegment[] {
  const ranges: { start: number; end: number; kind: HighlightKind; rank: number }[] = [];
  const collect = (pattern: RegExp, kind: HighlightKind, rank: number) => {
    for (const match of text.matchAll(pattern))
      if (match[0]) ranges.push({ start: match.index, end: match.index + match[0].length, kind, rank });
  };
  const term = query?.trim() ?? '';
  if (term.length >= 2) collect(new RegExp(escapeRegExp(term), 'giu'), 'match', 0);
  if (rules) {
    collect(DEADLINE_IN_TEXT, 'deadline', 1);
    collect(DATE_IN_TEXT, 'date', 2);
    collect(LONG_DATE_IN_TEXT, 'date', 2);
  }
  ranges.sort((a, b) => a.start - b.start || a.rank - b.rank || b.end - a.end);
  const segments: TextSegment[] = [];
  let at = 0;
  for (const range of ranges) {
    if (range.start < at) continue;
    if (range.start > at) segments.push({ text: text.slice(at, range.start) });
    segments.push({ text: text.slice(range.start, range.end), kind: range.kind });
    at = range.end;
  }
  if (at < text.length) segments.push({ text: text.slice(at) });
  return segments;
}
