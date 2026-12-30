import type { CSSProperties } from 'react';

/** Cores de quem não tem foto e, nos grupos, do nome de quem escreve: uma por pessoa, sempre a mesma. */
const NAMES = ['--wa-name-blue', '--wa-name-green', '--wa-name-amber', '--wa-name-red', '--wa-name-slate'];

export const toneOf = (id: string) =>
  [...id].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) >>> 0, 0) % NAMES.length;

export const toneStyle = (id: string | null | undefined): CSSProperties | undefined =>
  id ? ({ '--wa-name': `var(${NAMES[toneOf(id)]})` } as CSSProperties) : undefined;
