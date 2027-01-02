export const SHORTCUT_MAX = 25;

/** Tira do atalho o que não pode ficar nele: a barra, espaços e sinais. */
export const cleanShortcut = (value: string) =>
  value
    .replace(/\s+/g, '-')
    .replace(/[^\p{L}\p{N}_.-]/gu, '')
    .slice(0, SHORTCUT_MAX);

/** Texto da resposta rápida. Com anexo ele vai de legenda, e a Meta aceita menos que numa mensagem comum. */
export const replyMax = (attached: boolean) => (attached ? 1024 : 4000);

/** O que dizer do texto que não cabe na conversa; `null` quando cabe. */
export const replyTooLong = (body: string, attached: boolean) =>
  body.trim().length > replyMax(attached)
    ? `O texto pode ter até ${replyMax(attached).toLocaleString('pt-BR')} caracteres${attached ? ' com o anexo' : ''}.`
    : null;
