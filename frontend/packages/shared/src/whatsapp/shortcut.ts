export const SHORTCUT_MAX = 25;

/** Tira do atalho o que não pode ficar nele: a barra, espaços e sinais. */
export const cleanShortcut = (value: string) =>
  value
    .replace(/\s+/g, '-')
    .replace(/[^\p{L}\p{N}_.-]/gu, '')
    .slice(0, SHORTCUT_MAX);
