/** Textos e regras de tela das conversas do WhatsApp. As datas seguem o fuso do navegador, como num aplicativo de mensagens. */

export const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const daysAgo = (d: Date, now: Date) => Math.round((day(now) - day(d)) / 86_400_000);

export const hour = (iso: string) =>
  new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

/** Na lista: a hora de hoje, "Ontem", o dia da semana e, depois disso, a data. */
export function listTime(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const ago = daysAgo(d, now);
  if (ago <= 0) return hour(iso);
  if (ago === 1) return 'Ontem';
  if (ago < 7) return d.toLocaleDateString('pt-BR', { weekday: 'long' }).replace('-feira', '');
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' });
}

/**
 * Iniciais do contato: a primeira letra do primeiro e do último nome, ou uma só quando há um nome. Emoji, número e símbolo,
 * comuns no nome do perfil do WhatsApp, não contam; sem nenhuma letra, `null`.
 */
export function contactInitials(name: string | null | undefined): string | null {
  const letters = (name ?? '')
    .normalize('NFC')
    .split(/\s+/)
    .flatMap((word) => word.match(/\p{L}/u) ?? []);
  if (!letters.length) return null;
  return (letters[0] + (letters.length > 1 ? letters[letters.length - 1] : '')).toLocaleUpperCase('pt-BR');
}

/** Nome de cada tipo de mensagem que não é texto. */
export const MEDIA_LABEL: Record<string, string> = {
  image: 'Foto',
  sticker: 'Figurinha',
  video: 'Vídeo',
  audio: 'Áudio',
  voice: 'Mensagem de voz',
  document: 'Documento',
  location: 'Localização',
};

/** O que dá para encaminhar: texto, arquivo já recebido, localização e contato. */
export const canForward = (m: {
  type: string;
  body: string | null;
  media: { status: string } | null;
  revoked: boolean;
}): boolean =>
  !m.revoked &&
  (m.media
    ? m.media.status === 'READY'
    : ['location', 'contacts'].includes(m.type) ||
      (['text', 'template'].includes(m.type) && !!m.body?.trim()));

type Turn = { direction: string; origin: string; sentBy: string | null; sentAt: string };

/** A mensagem começa uma sequência (ponta do balão e nome de quem escreveu): mudou o lado, a pessoa ou o dia. */
export const startsTurn = (m: Turn, before: Turn | undefined): boolean =>
  !before ||
  before.direction !== m.direction ||
  before.origin !== m.origin ||
  before.sentBy !== m.sentBy ||
  dayTitle(before.sentAt) !== dayTitle(m.sentAt);

/** Separador de dia na conversa. */
export function dayTitle(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const ago = daysAgo(d, now);
  if (ago <= 0) return 'Hoje';
  if (ago === 1) return 'Ontem';
  return d.toLocaleDateString('pt-BR', {
    day: 'numeric',
    month: 'long',
    ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  });
}

/** Janela de 24 horas aberta pela última mensagem do cliente. */
export const windowOpen = (endsAt: string | null, now = Date.now()) =>
  !!endsAt && new Date(endsAt).getTime() > now;

/** Quanto falta para a janela fechar, só na última hora e meia: antes disso o aviso seria ruído. */
export function closingSoon(endsAt: string | null, now = Date.now()): string | null {
  if (!endsAt) return null;
  const minutes = Math.floor((new Date(endsAt).getTime() - now) / 60_000);
  if (minutes < 0 || minutes > 90) return null;
  return minutes < 1 ? 'menos de 1 minuto' : minutes === 1 ? '1 minuto' : `${minutes} minutos`;
}

export const duration = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

export const fileSize = (bytes: number) =>
  bytes >= 1_048_576
    ? `${(bytes / 1_048_576).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`
    : `${Math.max(1, Math.round(bytes / 1024)).toLocaleString('pt-BR')} KB`;

/** Variáveis ({{cliente.nome}}) que ficaram sem dado: seguram o envio até a pessoa completar. */
export const missingVariables = (text: string): string[] => [
  ...new Set(text.match(/\{\{\s*[a-z_]+\.[a-z_]+\s*\}\}/giu) ?? []),
];

const VARIABLE_LABEL: Record<string, string> = {
  'cliente.nome': 'nome do cliente',
  'processo.titulo': 'título do processo',
  'processo.numero': 'número do processo',
  'escritorio.nome': 'nome do escritório',
  'data.hoje': 'data de hoje',
};
export const variableLabel = (token: string) => {
  const key = token.replace(/[{}\s]/g, '').toLowerCase();
  return VARIABLE_LABEL[key] ?? key.replace(/[._]/g, ' ');
};

/** Tamanhos que a Meta aceita, iguais aos de `OutgoingFile` no servidor. */
export function fileProblem(file: File): string | null {
  if (file.size === 0) return `“${file.name}” está vazio.`;
  const limit = file.type.startsWith('image/') ? 5 : /^(video|audio)\//.test(file.type) ? 16 : 25;
  return file.size > limit * 1_048_576 ? `“${file.name}” passa do limite de ${limit} MB.` : null;
}

export type TextPart = { text: string; style?: 'bold' | 'italic' | 'strike' | 'code'; href?: string };

// O sinal colado numa letra antes (`a*b*`) não formata; a conferência fica no código porque o Safari antigo não lê `(?<!…)`.
const INLINE =
  /(https?:\/\/[^\s<>"]+)|(?:\*(\S(?:[^*\n]*\S)?)\*|_(\S(?:[^_\n]*\S)?)_|~(\S(?:[^~\n]*\S)?)~|`([^`\n]+)`)(?![\p{L}\p{N}])/gu;
const WORD_END = /[\p{L}\p{N}]$/u;

/** Formatação do WhatsApp (*negrito*, _itálico_, ~riscado~, `código`) e links. O resto sai como foi escrito. */
export function formatText(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let at = 0;
  for (const m of text.matchAll(INLINE)) {
    if (!m[1] && WORD_END.test(text.slice(Math.max(0, m.index - 2), m.index))) continue;
    if (m.index > at) parts.push({ text: text.slice(at, m.index) });
    if (m[1]) {
      // A pontuação do fim da frase não faz parte do endereço.
      const href = m[1].replace(/[.,;:!?)\]]+$/, '');
      parts.push({ text: href, href });
      if (href.length < m[1].length) parts.push({ text: m[1].slice(href.length) });
    } else if (m[2]) parts.push({ text: m[2], style: 'bold' });
    else if (m[3]) parts.push({ text: m[3], style: 'italic' });
    else if (m[4]) parts.push({ text: m[4], style: 'strike' });
    else parts.push({ text: m[5], style: 'code' });
    at = m.index + m[0].length;
  }
  if (at < text.length) parts.push({ text: text.slice(at) });
  return parts;
}
