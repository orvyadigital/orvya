import type { CSSProperties } from 'react';

/** Cores de quem não tem foto e, nos grupos, do nome de quem escreve: uma por pessoa, sempre a mesma (styles/whatsapp.css). */
const TONES = ['blue', 'green', 'orange', 'pink', 'purple', 'red', 'teal', 'yellow'] as const;

const toneOf = (id: string) =>
  TONES[[...id].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) >>> 0, 0) % TONES.length];

/** Classe do avatar; sem identificador, o cinza. */
export const faceClass = (id: string | null | undefined) =>
  id ? `wa-face wa-face-${toneOf(id)}` : 'wa-face';

export const toneStyle = (id: string | null | undefined): CSSProperties | undefined =>
  id ? ({ '--wa-name': `var(--wa-name-${toneOf(id)})` } as CSSProperties) : undefined;
