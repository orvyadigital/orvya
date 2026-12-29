// Gera o desenho que se repete atrás das mensagens do WhatsApp, o mesmo no app e no web:
// src/features/whatsapp/doodles.generated.ts e frontend/apps/web/src/styles/whatsapp-fundo.svg.
// São ícones do catálogo (packages/ui/src/icon-paths.ts), girados e juntados num traço só. Assim a tela põe um desenho por
// quadro, e não um por ícone.
//
// Uso, em mobile/, só para trocar os ícones ou o arranjo:
//   node scripts/gerar-fundo-da-conversa.mjs
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import prettier from 'prettier';
import { ICON_PATHS } from '../../frontend/packages/ui/src/icon-paths.ts';

const OUTPUT = fileURLToPath(new URL('../src/features/whatsapp/doodles.generated.ts', import.meta.url));
const WEB = fileURLToPath(new URL('../../frontend/apps/web/src/styles/whatsapp-fundo.svg', import.meta.url));

/** Seis por seis, uma fileira meio passo à frente da outra; em número par, elas continuam se encaixando no quadro seguinte. */
const ROWS = [
  ['gavel', 'smile', 'file-alt', 'phone', 'star', 'briefcase'],
  ['camera', 'calendar-alt', 'thumbs-up', 'key', 'comment-lines', 'clock'],
  ['landmark', 'paperclip', 'microphone', 'globe', 'tag', 'paper-plane'],
  ['lightbulb', 'receipt', 'home', 'signature', 'bell', 'book-open'],
  ['mobile', 'bolt', 'shield-check', 'envelope', 'map-marker-alt', 'folder'],
  ['pen-to-square', 'id-card', 'lock', 'clipboard-list', 'search', 'newspaper'],
];
const CELL = 48;
const SCALE = 1.12;
const SIDE = CELL * ROWS.length;
const TURNS = [-18, 12, -8, 22, -14, 9, 16, -21, 6, -11, 19, -6];

/** Quantas medidas cada passo leva. */
const SIZES = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

/** Os passos de um desenho. As duas marcas de um arco vêm coladas no número seguinte ("0 01.47"). */
function parse(d) {
  const steps = [];
  for (const [, letter, body] of d.matchAll(/([a-z])([^a-z]*)/gi)) {
    const size = SIZES[letter.toUpperCase()];
    const values = [];
    let rest = body;
    for (;;) {
      rest = rest.replace(/^[\s,]+/, '');
      if (!rest) break;
      const flag = size === 7 && [3, 4].includes(values.length % 7);
      const [text] = (flag ? /^[01]/ : /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/i).exec(rest) ?? [];
      if (!text) throw new Error(`Desenho não entendido: ${d}`);
      values.push(Number(text));
      rest = rest.slice(text.length);
    }
    if (size ? !values.length || values.length % size : values.length)
      throw new Error(`Passo ${letter} incompleto: ${d}`);
    if (!size) steps.push([letter]);
    for (let at = 0; at < values.length; at += size)
      // Depois do primeiro ponto, um "M" com mais pontos são linhas.
      steps.push([
        at && /m/i.test(letter) ? (letter === 'M' ? 'L' : 'l') : letter,
        ...values.slice(at, at + size),
      ]);
  }
  return steps;
}

const tidy = (value) => {
  const short = Math.round(value * 100) / 100;
  // Os pontos são linhas mínimas: arredondados para zero, sumiriam.
  return short || (Math.abs(value) > 1e-6 ? 0.01 * Math.sign(value) : 0);
};

/** O mesmo desenho, girado e aumentado em volta do meio da grade de 24, com o meio em (cx, cy). */
function place(d, cx, cy, degrees) {
  const angle = (degrees * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle) * SCALE, Math.sin(angle) * SCALE];
  const shift = (x, y) => [x * cos - y * sin, x * sin + y * cos].map(tidy);
  const point = (x, y) => {
    const [px, py] = shift(x - 12, y - 12);
    return [tidy(px + cx), tidy(py + cy)];
  };
  let [x, y, startX, startY] = [0, 0, 0, 0];
  return parse(d)
    .map(([letter, ...values]) => {
      const name = letter.toUpperCase();
      const relative = letter !== name;
      const move = relative ? shift : point;
      if (name === 'Z') {
        [x, y] = [startX, startY];
        return 'z';
      }
      if (name === 'H' || name === 'V') {
        const [toX, toY] = name === 'H' ? [values[0], relative ? 0 : y] : [relative ? 0 : x, values[0]];
        [x, y] = relative ? [x + toX, y + toY] : [toX, toY];
        return `${relative ? 'l' : 'L'}${move(toX, toY).join(' ')}`;
      }
      const [endX, endY] = values.slice(-2);
      [x, y] = relative ? [x + endX, y + endY] : [endX, endY];
      if (name === 'M') [startX, startY] = [x, y];
      if (name === 'A') {
        const [rx, ry, turn, large, sweep] = values;
        return `${letter}${tidy(rx * SCALE)} ${tidy(ry * SCALE)} ${tidy(turn + degrees)} ${large} ${sweep} ${move(endX, endY).join(' ')}`;
      }
      const points = [];
      for (let at = 0; at < values.length; at += 2) points.push(...move(values[at], values[at + 1]));
      return `${letter}${points.join(' ')}`;
    })
    .join('');
}

const drawing = ROWS.flatMap((row, line) =>
  row.map((name, index) => {
    const icon = ICON_PATHS[name];
    if (!icon?.stroke) throw new Error(`O ícone ${name} não é de traço.`);
    return place(
      icon.d,
      CELL * (index + (line % 2 ? 0.75 : 0.25)),
      CELL * (line + 0.5),
      TURNS[(line * 5 + index * 7) % TURNS.length],
    );
  }),
).join('');

const source = `// Gerado por scripts/gerar-fundo-da-conversa.mjs a partir dos ícones do catálogo. Não editar.
/** Lado do quadro que se repete. */
export const DOODLES_SIDE = ${SIDE};
export const DOODLES =
  '${drawing}';
`;
writeFileSync(
  OUTPUT,
  await prettier.format(source, { ...(await prettier.resolveConfig(OUTPUT)), filepath: OUTPUT }),
);

// No web, o arquivo é uma máscara: a cor vem do CSS. A imagem corta o que passa da borda, e as cópias ao lado completam os
// ícones que ficam entre um quadro e outro.
writeFileSync(
  WEB,
  `<svg xmlns="http://www.w3.org/2000/svg" width="${SIDE}" height="${SIDE}" viewBox="0 0 ${SIDE} ${SIDE}" fill="none" stroke="#000" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path id="d" d="${drawing}"/><use href="#d" x="-${SIDE}"/><use href="#d" x="${SIDE}"/></svg>\n`,
);
