// Uso: node scripts/icon-scale.mjs
// Gera apps/web/src/layouts/iconScale.ts: quanto aumentar ou reduzir cada ícone do app para todos terem o mesmo tamanho à vista no
// menu lateral e nas listas suspensas (02/01/2027, pedido do dono), como na Intercom: caixa de 16 px e desenho de uns 14 px. Rodar
// depois de mudar os ícones do app (console-icons.mjs) ou os do chat do WhatsApp (modules/whatsapp/icons.ts).
import { readFileSync, writeFileSync } from 'node:fs';

const web = (file) => new URL(`../../../apps/web/src/${file}`, import.meta.url);
const SIZE = { m: 2, l: 2, t: 2, h: 1, v: 1, c: 6, s: 4, q: 4, a: 7, z: 0 };
/** O lado do desenho à vista (a média da largura e da altura) e o maior lado que ele pode ter, na caixa de 16. */
const TARGET = 13.5;
const LIMIT = 15;
/** O que é pequeno de propósito: setas, sinais, traços e pontos. */
const SMALL =
  /^(angle|arrow|sort|ellipsis|plus$|minus$|times$|check$|check-double|circle$|square$|stop|play$|pause|grip|exclamation$|quote|window|wifi|bold|italic|underline|strike|align|list|outdent|remove-format|bars$|spinner)/;

/** O quadro que o traçado ocupa, pelos pontos dele (curvas e arcos em 16 passos). */
function box(d) {
  const points = [];
  let [x, y, startX, startY] = [0, 0, 0, 0];
  let control = null;
  const add = (a, b) => points.push([a, b]);
  for (const [, letter, text] of d.matchAll(/([a-z])([^a-z]*)/gi)) {
    let kind = letter.toLowerCase();
    const size = SIZE[kind];
    const relative = letter === kind;
    if (!size) {
      [x, y, control] = [startX, startY, null];
      continue;
    }
    const values = [];
    let rest = text;
    while ((rest = rest.replace(/^[\s,]+/, ''))) {
      const flag = size === 7 && [3, 4].includes(values.length % 7);
      const [token] = (flag ? /^[01]/ : /^[-+]?(\d+\.?\d*|\.\d+)/).exec(rest);
      values.push(Number(token));
      rest = rest.slice(token.length);
    }
    for (let n = 0; n < values.length; n += size) {
      const v = values.slice(n, n + size);
      const [ox, oy] = relative ? [x, y] : [0, 0];
      const from = [x, y];
      if (kind === 'h') x = ox + v[0];
      else if (kind === 'v') y = oy + v[0];
      else [x, y] = [ox + v[size - 2], oy + v[size - 1]];
      if (kind === 'c' || kind === 's' || kind === 'q') {
        const first =
          kind === 's'
            ? control
              ? [2 * from[0] - control[0], 2 * from[1] - control[1]]
              : from
            : [ox + v[0], oy + v[1]];
        const second = kind === 'q' ? first : [ox + v[size - 4], oy + v[size - 3]];
        for (let step = 1; step < 16; step += 1) {
          const t = step / 16;
          const at = (i) =>
            kind === 'q'
              ? (1 - t) ** 2 * from[i] + 2 * (1 - t) * t * first[i] + t * t * [x, y][i]
              : (1 - t) ** 3 * from[i] +
                3 * (1 - t) ** 2 * t * first[i] +
                3 * (1 - t) * t * t * second[i] +
                t ** 3 * [x, y][i];
          add(at(0), at(1));
        }
        control = kind === 'q' ? null : second;
      } else control = null;
      if (kind === 'a') {
        let [rx, ry] = [v[0], v[1]];
        const [dx, dy] = [(from[0] - x) / 2, (from[1] - y) / 2];
        const grow = Math.sqrt(Math.max(1, (dx / rx) ** 2 + (dy / ry) ** 2));
        [rx, ry] = [rx * grow, ry * grow];
        const sum = (rx * dy) ** 2 + (ry * dx) ** 2;
        const k = Math.sqrt(Math.max(0, ((rx * ry) ** 2 - sum) / (sum || 1))) * (v[3] === v[4] ? -1 : 1);
        const [cx, cy] = [(k * rx * dy) / ry, (-k * ry * dx) / rx];
        const begin = Math.atan2((dy - cy) / ry, (dx - cx) / rx);
        let turn = Math.atan2((-dy - cy) / ry, (-dx - cx) / rx) - begin;
        if (v[4] && turn < 0) turn += 2 * Math.PI;
        if (!v[4] && turn > 0) turn -= 2 * Math.PI;
        for (let step = 1; step < 16; step += 1) {
          const angle = begin + (turn * step) / 16;
          add(cx + (from[0] + x) / 2 + rx * Math.cos(angle), cy + (from[1] + y) / 2 + ry * Math.sin(angle));
        }
      }
      add(x, y);
      if (kind === 'm') {
        [startX, startY] = [x, y];
        kind = 'l';
      }
    }
  }
  const side = (i) => Math.max(...points.map((p) => p[i])) - Math.min(...points.map((p) => p[i]));
  return [side(0), side(1)];
}

const paths = (file) =>
  [...readFileSync(web(file), 'utf8').matchAll(/(?:'([\w-]+)'|([\w-]+)):\s*'([Mm][^']+)'/g)].map(
    ([, quoted, plain, d]) => [quoted ?? plain, d],
  );
function scales(entries, grid) {
  return Object.entries(Object.fromEntries(entries))
    .filter(([name]) => !SMALL.test(name))
    .map(([name, d]) => {
      const [width, height] = box(d).map((side) => (side * 16) / grid);
      return [name, Math.min(TARGET / Math.sqrt(width * height), LIMIT / Math.max(width, height))];
    })
    .filter(([, scale]) => Math.abs(scale - 1) >= 0.02)
    .sort(([a], [b]) => (a < b ? -1 : 1));
}
const list = (name, entries) => [
  `export const ${name}: NonNullable<IconSet['scale']> = {`,
  ...entries.map(([key, scale]) => `  ${/^\w+$/.test(key) ? key : `'${key}'`}: ${Number(scale.toFixed(2))},`),
  '};',
];
const app = scales([...paths('layouts/superAdminIcons.ts'), ...paths('layouts/appIcons.ts')], 16);
const whatsapp = scales(paths('modules/whatsapp/icons.ts'), 24);
writeFileSync(
  web('layouts/iconScale.ts'),
  [
    '// Gerado por packages/ui/scripts/icon-scale.mjs: a escala que iguala o tamanho à vista dos ícones no menu e nas listas.',
    "import type { IconSet } from '@orvya/ui';",
    '',
    '/** Os ícones do app (appIcons.ts). */',
    ...list('APP_ICON_SCALE', app),
    '',
    '/** Os do chat do WhatsApp (modules/whatsapp/icons.ts). */',
    ...list('WHATSAPP_ICON_SCALE', whatsapp),
    '',
  ].join('\n'),
);
console.log(`${app.length} ícones do app e ${whatsapp.length} do chat do WhatsApp`);
