import { expect, it } from 'vitest';
import appColors from '@/styles/app-rhea.css?raw';
import fieldFocus from '@/styles/field-focus.css?raw';
import preset from '@/styles/rhea.css?raw';
import consoleColors from '@/styles/superadmin-rhea.css?raw';

const clean = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');

/** Regras de fora (sem recuo) que não começam pelo seletor da moldura. */
const outside = (css: string, shell: RegExp) =>
  clean(css)
    .split('\n')
    .filter((line) => /^\S/.test(line) && line.endsWith('{'))
    .filter((line) => line !== '@font-face {')
    .filter((line) => !shell.test(line));

it('prende o desenho às molduras do app e do console, e as cores de cada um à dele', () => {
  expect(outside(preset, /^:is\(#rhea, :root(\.dark)?\[data-shell\]\)/)).toEqual([]);
  expect(outside(appColors, /^:is\(#app-rhea, :root(\.dark)?\[data-shell='app'\]\)/)).toEqual([]);
  expect(outside(consoleColors, /^:is\(#console-rhea, :root(\.dark)?\[data-shell='superadmin'\]\)/)).toEqual(
    [],
  );
});

it('a paleta do console não entra no desenho nem nas cores do app', () => {
  for (const css of [preset, appColors]) expect(clean(css)).not.toContain('--console-');
});

it('o foco dos campos vale fora do console, em cinza e sem anel', () => {
  expect(
    outside(fieldFocus, /^:is\(#field-focus, :root(\.dark)?:not\(\[data-shell='superadmin'\]\)\)/),
  ).toEqual([]);
  expect(clean(fieldFocus)).not.toMatch(/--(focus-ring|focus-outline|ring|primary|console)/);
});

it('as abas em pílula são só do console: no app, são sublinhadas', () => {
  for (const css of [preset, appColors]) expect(clean(css)).not.toContain('.orvya-tab');
  expect(clean(consoleColors)).toContain('.orvya-tab-bar');
});

it('o fundo transparente dos botões de ícone poupa os dias do calendário', () => {
  const rule = clean(preset)
    .split('}')
    .find((block) => block.includes('background-color: transparent !important') && block.includes('icon-xs'));
  expect(rule).toContain("[data-slot='calendar'] [data-day]");
});
