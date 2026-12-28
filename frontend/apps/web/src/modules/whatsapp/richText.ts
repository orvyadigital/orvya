/**
 * Formatação do WhatsApp: o texto leva os sinais (*negrito*, _itálico_, ~riscado~, `código`) e quem mostra é o aplicativo de
 * cada um. Aqui ficam a leitura dos sinais, os botões da cápsula e a conversão do que é colado.
 */
export type TextStyle = 'bold' | 'italic' | 'strike' | 'code';
export type BlockStyle = 'number' | 'bullet' | 'quote';
export type TextPart = { text: string; styles?: TextStyle[]; href?: string };

const STYLES: TextStyle[] = ['bold', 'italic', 'strike', 'code'];
const SIGN: Record<TextStyle, string> = { bold: '*', italic: '_', strike: '~', code: '`' };

// O sinal colado numa letra antes (`a*b*`) não formata; a conferência fica no código porque o Safari antigo não lê `(?<!…)`.
const INLINE =
  /(https?:\/\/[^\s<>"]+)|```([^`]+)```|(?:\*([^\s*](?:[^*\n]*[^\s*])?)\*|_([^\s_](?:[^_\n]*[^\s_])?)_|~([^\s~](?:[^~\n]*[^\s~])?)~|`([^`\n]+)`)(?![\p{L}\p{N}])/gu;
const WORD = /[\p{L}\p{N}]/u;
const WORD_START = /^[\p{L}\p{N}]/u;
const WORD_END = /[\p{L}\p{N}]$/u;

/** `sign`: quantos caracteres o sinal ocupa de cada lado. */
type Span = { from: number; to: number; sign: number; style?: TextStyle; href?: string };

/** Links e formatações do texto, sem olhar dentro deles. */
function scan(text: string): Span[] {
  const spans: Span[] = [];
  for (const m of text.matchAll(INLINE)) {
    const from = m.index;
    if (m[1]) {
      // A pontuação do fim da frase não faz parte do endereço.
      const href = m[1].replace(/[.,;:!?)\]]+$/, '');
      spans.push({ from, to: from + href.length, sign: 0, href });
    } else if (m[2]) spans.push({ from, to: from + m[0].length, sign: 3, style: 'code' });
    else if (!WORD_END.test(text.slice(Math.max(0, from - 2), from)))
      spans.push({
        from,
        to: from + m[0].length,
        sign: 1,
        style: STYLES[[m[3], m[4], m[5], m[6]].findIndex((x) => x !== undefined)],
      });
  }
  return spans;
}

/** Todas as formatações, inclusive uma dentro da outra (`*_assim_*`), nas posições do texto inteiro. */
function styled(text: string, offset = 0): (Span & { style: TextStyle })[] {
  return scan(text).flatMap((s) => {
    if (!s.style) return [];
    const here = { ...s, style: s.style, from: s.from + offset, to: s.to + offset };
    if (s.style === 'code') return [here];
    return [here, ...styled(text.slice(s.from + s.sign, s.to - s.sign), here.from + s.sign)];
  });
}

/** O texto em partes, sem os sinais, com a formatação e os links. O resto sai como foi escrito. */
export function formatText(text: string, styles: TextStyle[] = []): TextPart[] {
  const parts: TextPart[] = [];
  const plain = (part: string) => part && parts.push({ text: part, ...(styles.length ? { styles } : {}) });
  let at = 0;
  for (const s of scan(text)) {
    plain(text.slice(at, s.from));
    const inside = text.slice(s.from + s.sign, s.to - s.sign);
    if (s.href) parts.push({ text: s.href, href: s.href, ...(styles.length ? { styles } : {}) });
    else if (s.style === 'code') parts.push({ text: inside, styles: [...styles, 'code'] });
    else parts.push(...formatText(inside, [...styles, s.style!]));
    at = s.to;
  }
  plain(text.slice(at));
  return parts;
}

/** Os trechos citados (`> `) separados do resto; os itens de lista ganham o ponto. */
export function formatBlocks(text: string): { quote: boolean; parts: TextPart[] }[] {
  if (text.includes('```')) return [{ quote: false, parts: formatText(text) }];
  const blocks: { quote: boolean; lines: string[] }[] = [];
  for (const line of text.split('\n')) {
    const quote = /^> ?\S/.test(line);
    const shown = quote ? line.replace(/^> ?/, '') : line.replace(/^[-*] (?=\S)/, '• ');
    const last = blocks[blocks.length - 1];
    if (last?.quote === quote) last.lines.push(shown);
    else blocks.push({ quote, lines: [shown] });
  }
  return blocks.map(({ quote, lines }) => ({ quote, parts: formatText(lines.join('\n')) }));
}

const LOOK: Record<TextStyle, string> = {
  bold: 'font-semibold',
  italic: 'italic',
  strike: 'line-through',
  code: 'font-mono',
};

/** Como o texto aparece na caixa: o trecho já formatado, com os sinais em cinza. */
export function composerMarks(text: string): { from: number; to: number; className: string }[] {
  const marks = styled(text).flatMap(({ from, to, sign, style }) => [
    { from, to: from + sign, className: 'wa-sign' },
    { from: from + sign, to: to - sign, className: LOOK[style] },
    { from: to - sign, to, className: 'wa-sign' },
  ]);
  for (const m of text.matchAll(/^> ?\S.*$/gm))
    marks.push({ from: m.index, to: m.index + m[0].length, className: 'text-muted-foreground' });
  return marks;
}

/** Troca de um trecho do texto; `select` é o que fica selecionado depois. */
export interface TextEdit {
  from: number;
  to: number;
  insert: string;
  select?: [number, number];
}

/** Trechos que o botão formata, um por linha (os sinais não passam de uma linha para outra) e sempre com palavras inteiras. */
function pieces(text: string, start: number, end: number): { from: number; to: number }[] {
  let from = start;
  let to = end;
  while (from < to && /\s/.test(text[from])) from++;
  while (to > from && /\s/.test(text[to - 1])) to--;
  // Seleção só de espaços: nada a formatar.
  if (from === to && start !== end) return [];
  while (from > 0 && WORD.test(text[from - 1])) from--;
  while (to < text.length && WORD.test(text[to])) to++;
  const found: { from: number; to: number }[] = [];
  let at = from;
  for (const line of text.slice(from, to).split('\n')) {
    const lead = line.length - line.trimStart().length;
    if (line.trim()) found.push({ from: at + lead, to: at + lead + line.trim().length });
    at += line.length + 1;
  }
  return found;
}

const covers = (text: string, style: TextStyle, list: { from: number; to: number }[]) => {
  const spans = styled(text).filter((s) => s.style === style);
  const found = list.map((p) => spans.find((s) => s.from <= p.from && s.to >= p.to));
  return { spans, found, all: list.length > 0 && found.every(Boolean) };
};

/** Formatações que valem para a seleção inteira: os botões que aparecem marcados. */
export function activeStyles(text: string, start: number, end: number): TextStyle[] {
  const list = pieces(text, start, end);
  return STYLES.filter((style) => covers(text, style, list).all);
}

/** Põe a formatação na seleção ou, se ela já a tem inteira, tira. Sem seleção, vale para a palavra do cursor. */
export function toggleStyle(text: string, start: number, end: number, style: TextStyle): TextEdit | null {
  const sign = SIGN[style];
  const list = pieces(text, start, end);
  if (!list.length)
    return start === end
      ? { from: start, to: end, insert: sign + sign, select: [start + 1, start + 1] }
      : null;
  const { spans, found, all } = covers(text, style, list);
  const drop = new Set<Span>();
  const signs: number[] = [];
  if (all) found.forEach((s) => drop.add(s!));
  else
    list.forEach((p, n) => {
      if (found[n]) return;
      let { from, to } = p;
      // O que já estava formatado dentro da seleção entra no trecho novo, sem sinal repetido.
      for (const s of spans)
        if (s.from < to && s.to > from) {
          drop.add(s);
          from = Math.min(from, s.from);
          to = Math.max(to, s.to);
        }
      p.from = from;
      p.to = to;
      signs.push(from, to);
    });
  const gone = new Set<number>();
  for (const s of drop)
    for (let n = 0; n < s.sign; n++) {
      gone.add(s.from + n);
      gone.add(s.to - 1 - n);
    }
  const first = list[0].from;
  const last = list[list.length - 1].to;
  const from = Math.min(first, ...gone);
  const to = Math.max(last, ...[...gone].map((n) => n + 1));
  let insert = '';
  let a = 0;
  let b = 0;
  let caret = 0;
  for (let n = from; n <= to; n++) {
    if (n === last) b = from + insert.length;
    if (signs.includes(n)) insert += sign;
    if (n === first) a = from + insert.length;
    if (n === start) caret = start === last ? b : from + insert.length;
    if (n < to && !gone.has(n)) insert += text[n];
  }
  return { from, to, insert, select: start === end ? [caret, caret] : [a, b] };
}

const PREFIX = /^(?:[-*] |\d{1,3}\. |> )/;
const BLOCK: Record<BlockStyle, RegExp> = { bullet: /^[-*] /, number: /^\d{1,3}\. /, quote: /^> / };
const lineStart = (text: string, at: number) => (at ? text.lastIndexOf('\n', at - 1) + 1 : 0);
const lineEnd = (text: string, at: number) => {
  const found = text.indexOf('\n', at);
  return found < 0 ? text.length : found;
};

export function activeBlock(text: string, start: number, end: number): BlockStyle | null {
  const lines = text
    .slice(lineStart(text, start), lineEnd(text, end))
    .split('\n')
    .filter((line) => line.trim());
  const kinds: BlockStyle[] = ['number', 'bullet', 'quote'];
  return (lines.length && kinds.find((kind) => lines.every((line) => BLOCK[kind].test(line)))) || null;
}

/** Lista ou citação nas linhas da seleção; de novo, tira. */
export function toggleBlock(text: string, start: number, end: number, kind: BlockStyle): TextEdit {
  const from = lineStart(text, start);
  const to = lineEnd(text, end);
  const on = activeBlock(text, start, end) === kind;
  let count = 0;
  const insert = text
    .slice(from, to)
    .split('\n')
    .map((line) => {
      if (!line.trim()) return line;
      const bare = line.replace(PREFIX, '');
      return on ? bare : `${kind === 'number' ? `${++count}. ` : kind === 'bullet' ? '- ' : '> '}${bare}`;
    })
    .join('\n');
  return { from, to, insert, select: [from, from + insert.length] };
}

/** Quebra de linha: a lista e a citação continuam na linha de baixo e, num item vazio, terminam. */
export function breakLine(text: string, start: number, end: number): TextEdit {
  const from = lineStart(text, start);
  const prefix = start === end ? /^(?:[-*] |(\d{1,3})\. |> )/.exec(text.slice(from, start)) : null;
  if (!prefix) return { from: start, to: end, insert: '\n' };
  if (!text.slice(from + prefix[0].length, lineEnd(text, start)).trim())
    return { from, to: from + prefix[0].length, insert: '' };
  return { from: start, to: end, insert: `\n${prefix[1] ? `${Number(prefix[1]) + 1}. ` : prefix[0]}` };
}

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
    let item = 0;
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
