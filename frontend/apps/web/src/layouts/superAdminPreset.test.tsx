import { expect, it } from 'vitest';
import css from '@/styles/superadmin-rhea.css?raw';

it('prende todas as regras do preset ao console', () => {
  const outside = css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((line) => /^\S/.test(line) && line.endsWith('{'))
    .filter((line) => line !== '@font-face {')
    .filter((line) => !/^:is\(#console-rhea, :root(\.dark)?\[data-shell='superadmin'\]\)/.test(line));
  expect(outside).toEqual([]);
});
