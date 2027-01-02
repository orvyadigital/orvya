import { SIGN, STYLES, styledRanges, WORD_END, type TextStyle } from '@orvya/shared/whatsapp';

/** Formatação do WhatsApp: as regras são do pacote compartilhado; aqui ficam as classes da caixa e a conversão do que é colado. */
export {
  activeBlock,
  activeStyles,
  breakLine,
  formatBlocks,
  formatText,
  toggleBlock,
  toggleStyle,
  type BlockStyle,
  type TextEdit,
  type TextPart,
  type TextStyle,
} from '@orvya/shared/whatsapp';

const WORD_START = /^[\p{L}\p{N}]/u;

const LOOK: Record<TextStyle | 'sign' | 'quote', string> = {
  bold: 'font-semibold',
  italic: 'italic',
  strike: 'line-through',
  code: 'font-mono',
  sign: 'wa-sign',
  quote: 'text-muted-foreground',
};

/** Como o texto aparece na caixa: o trecho já formatado, com os sinais em cinza. */
export const composerMarks = (text: string): { from: number; to: number; className: string }[] =>
  styledRanges(text).map(({ from, to, style }) => ({ from, to, className: LOOK[style] }));

type Run = { text: string; styles: TextStyle[] };
const BLOCKS = /^(?:P|DIV|LI|UL|OL|H[1-6]|BLOCKQUOTE|PRE|SECTION|ARTICLE|HEADER|FOOTER)$/;
const TAGS: Record<string, TextStyle> = {
  B: 'bold',
  STRONG: 'bold',
  I: 'italic',
  EM: 'italic',
  S: 'strike',
  STRIKE: 'strike',
  DEL: 'strike',
  CODE: 'code',
  KBD: 'code',
  SAMP: 'code',
};

function stylesOf(el: HTMLElement, inherited: TextStyle[]): TextStyle[] {
  const set = new Set(inherited);
  const tag = TAGS[el.tagName] ?? (/^H[1-6]$/.test(el.tagName) ? 'bold' : undefined);
  if (tag) set.add(tag);
  // O estilo vale mais que a etiqueta: o Google Docs embrulha tudo num <b> de peso normal.
  const weight = el.style?.fontWeight;
  if (weight)
    set[weight === 'bold' || weight === 'bolder' || Number(weight) >= 600 ? 'add' : 'delete']('bold');
  const slant = el.style?.fontStyle;
  if (slant) set[slant === 'normal' ? 'delete' : 'add']('italic');
  if (/line-through/.test(`${el.style?.textDecoration} ${el.style?.textDecorationLine}`)) set.add('strike');
  return STYLES.filter((style) => set.has(style));
}

/** Texto formatado que a pessoa colou (Word, Google Docs, página), com os sinais do WhatsApp; `null` se não há formatação. */
export function fromHtml(html: string): string | null {
  // Tabela perde as colunas aqui: segue o texto simples, com as tabulações.
  if (!html || /<table\b/i.test(html)) return null;
  const lines: Run[][] = [[]];
  let rich = false;
  /** Nada escrito na linha ainda, ou só o marcador do item. */
  let fresh = true;
  const breakTo = () => {
    if (!fresh) lines.push([]);
    fresh = true;
  };
  const walk = (node: Node, styles: TextStyle[], marker: string) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = (node.textContent ?? '').replace(/\s+/g, ' ');
      if (!text.trim() && fresh) return;
      lines[lines.length - 1].push({ text: fresh ? text.trimStart() : text, styles });
      fresh = false;
      return;
    }
    if (!(node instanceof HTMLElement)) return;
    if (/^(?:SCRIPT|STYLE|TEMPLATE|TITLE)$/.test(node.tagName)) return;
    if (node.tagName === 'BR') {
      lines.push([]);
      fresh = true;
      return;
    }
    const block = BLOCKS.test(node.tagName);
    if (block) breakTo();
    if (node.tagName === 'LI' && marker) {
      lines[lines.length - 1].push({ text: marker, styles: [] });
      rich = true;
    }
    const inner = stylesOf(node, styles);
    let item = node instanceof HTMLOListElement ? node.start - 1 : 0;
    node.childNodes.forEach((child) => {
      const next = child.nodeName !== 'LI' ? '' : node.tagName === 'OL' ? `${++item}. ` : '- ';
      walk(child, inner, next);
    });
    if (block) breakTo();
  };
  walk(new DOMParser().parseFromString(html, 'text/html').body, [], '');

  const write = (line: Run[]) => {
    const runs: Run[] = [];
    for (const run of line) {
      const last = runs[runs.length - 1];
      if (last && last.styles.join() === run.styles.join()) last.text += run.text;
      else runs.push({ ...run });
    }
    let out = '';
    runs.forEach((run, n) => {
      const core = run.text.trim();
      const lead = run.text.slice(0, run.text.length - run.text.trimStart().length);
      const trail = run.text.slice(lead.length + core.length);
      // No meio de uma palavra o WhatsApp não formata: os sinais ficariam à vista.
      const glued =
        (!lead && WORD_END.test(out.slice(-2))) || (!trail && WORD_START.test(runs[n + 1]?.text ?? ''));
      if (!core || !run.styles.length || glued) {
        out += run.text;
        return;
      }
      rich = true;
      const signs = run.styles.map((style) => SIGN[style]);
      out += lead + signs.join('') + core + [...signs].reverse().join('') + trail;
    });
    return out.trimEnd();
  };
  const text = lines.map(write).join('\n').trim();
  return rich ? text : null;
}
