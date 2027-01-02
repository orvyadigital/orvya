import { listTime, startsTurn } from '@orvya/shared/whatsapp';
import type { Outgoing } from './outbox';
import { isNotice, isSound } from './status';
import type { Message } from './types';

const midnight = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

/**
 * O dia no separador, como no WhatsApp do iPhone: "Hoje", "Ontem", o dia da semana nos últimos sete dias e, antes disso, a
 * data curta, com o ano quando é outro.
 */
export function dayLabel(iso: string, now = new Date()): string {
  const date = new Date(iso);
  const ago = Math.round((midnight(now) - midnight(date)) / 86_400_000);
  if (ago <= 0) return 'Hoje';
  if (ago === 1) return 'Ontem';
  if (ago < 7) return date.toLocaleDateString('pt-BR', { weekday: 'long' });
  return date.toLocaleDateString(
    'pt-BR',
    date.getFullYear() === now.getFullYear()
      ? { weekday: 'short', day: 'numeric', month: 'short' }
      : { day: 'numeric', month: 'short', year: 'numeric' },
  );
}

/** Na lista: a hora de hoje, "Ontem", o dia da semana por extenso ("quinta-feira") e, depois disso, a data. */
export function rowTime(iso: string, now = new Date()): string {
  const ago = Math.round((midnight(now) - midnight(new Date(iso))) / 86_400_000);
  return ago > 1 && ago < 7 ? dayLabel(iso, now) : listTime(iso, now);
}

/** Quem escreveu, num grupo. Uma API anterior só manda o nome. */
const personOf = ({ author, authorId }: Message) => authorId ?? author ?? null;

const sameDay = (one: string, other: string) => midnight(new Date(one)) === midnight(new Date(other));

/** Uma linha da conversa: a mensagem, ou o envio a caminho, com o que aparece em volta dela. */
export type Entry = {
  /** A mesma do envio e da mensagem que ele vira: a linha não é refeita quando a resposta chega. */
  key: string;
  /** Começa uma sequência de quem escreve. */
  first: boolean;
  /** Termina a sequência. */
  last: boolean;
  /** Dia, quando esta é a primeira mensagem dele. */
  day: string | null;
  /** Quantas não lidas começam aqui, ao abrir a conversa. */
  unread: number;
  /** As não lidas que começam aqui são só áudios. */
  unheard: boolean;
} & ({ message: Message; pending?: undefined } | { message?: undefined; pending: Outgoing });

/** Mensagens na ordem de leitura e, depois, os envios que ainda não voltaram do servidor, da mais nova para a mais antiga. */
export function timeline(
  messages: Message[],
  outbox: Outgoing[],
  unreadFrom: { id: string; count: number } | null,
): Entry[] {
  const known = new Set(messages.map(({ clientId }) => clientId));
  const entries: Entry[] = messages.map((message, index) => {
    const before = messages[index - 1];
    return {
      key: message.clientId ?? message.id,
      message,
      // Num grupo, cada pessoa que escreve começa a própria sequência; um aviso não entra em nenhuma.
      first:
        startsTurn(message, before) ||
        isNotice(message) ||
        isNotice(before) ||
        personOf(message) !== personOf(before),
      last: true,
      day: !before || !sameDay(before.sentAt, message.sentAt) ? dayLabel(message.sentAt) : null,
      unread: unreadFrom?.id === message.id ? unreadFrom.count : 0,
      unheard:
        unreadFrom?.id === message.id &&
        messages.slice(index).every(({ direction, type }) => direction !== 'IN' || isSound(type)),
    };
  });
  outbox
    .filter(({ clientId }) => !known.has(clientId))
    .forEach((pending, index) => {
      const last = messages.at(-1);
      entries.push({
        key: pending.clientId,
        pending,
        first: index === 0 && last?.origin !== 'OFFICE',
        last: true,
        day:
          index === 0 && (!last || !sameDay(last.sentAt, pending.createdAt))
            ? dayLabel(pending.createdAt)
            : null,
        unread: 0,
        unheard: false,
      });
    });
  // Só depois de ver a seguinte se sabe quem termina a sequência; o dia e o aviso de não lidas no meio também a separam.
  return entries
    .map((entry, index) => {
      const next = entries[index + 1];
      return { ...entry, last: !next || next.first || !!next.day || next.unread > 0 };
    })
    .reverse();
}

/** O aviso de não lidas, como no WhatsApp: "Mensagem não ouvida: 1", quando só chegaram áudios, ou "Mensagens não lidas: 3". */
export const unreadLabel = (count: number, unheard = false) =>
  count === 1
    ? `Mensagem não ${unheard ? 'ouvida' : 'lida'}: 1`
    : `Mensagens não ${unheard ? 'ouvidas' : 'lidas'}: ${count}`;

/** Onde entra o aviso de não lidas: na mais antiga das últimas `count` recebidas. */
export function firstUnread(messages: Message[], count: number): { id: string; count: number } | null {
  if (!count) return null;
  let left = count;
  let found: string | null = null;
  for (let index = messages.length - 1; index >= 0 && left > 0; index--)
    if (messages[index].direction === 'IN') {
      found = messages[index].id;
      left--;
    }
  return found ? { id: found, count } : null;
}

/** O áudio que toca sozinho depois de outro. Depois da gravação ouvida antes do envio, que não está na conversa, nenhum. */
export function nextSound(messages: Message[], ended: string): Message | null {
  const index = messages.findIndex(({ id }) => id === ended);
  const next = index < 0 ? undefined : messages[index + 1];
  return next && isSound(next.type) && next.media?.status === 'READY' && !next.revoked ? next : null;
}

/** O separador na linha: o respiro da sequência e o dele em cima, e a altura. */
const CHIP_TOP = 34;
const CHIP = 20;
/** Folga entre a data que flutua e a que chega embaixo dela. */
const CHIP_GAP = 4;

/**
 * A data que flutua no alto da conversa enquanto ela rola: a do que está ali. Quando o separador do dia seguinte chega, ele a
 * empurra para cima (`shift`, em pontos). `null` no começo da conversa, onde o primeiro separador já está à vista. `edge` é a
 * distância, a partir do fim da conversa, da linha em que a data flutua; `heightOf`, a altura de cada linha já desenhada.
 */
export function floatingDay(
  entries: Entry[],
  edge: number,
  heightOf: (key: string) => number,
): { day: string; shift: number } | null {
  let end = 0;
  /** O separador mais próximo abaixo da linha, que é o do dia seguinte. */
  let below: number | null = null;
  for (const entry of entries) {
    end += heightOf(entry.key);
    if (!entry.day) continue;
    const chip = end - CHIP_TOP;
    if (chip >= edge) {
      const room = below === null ? CHIP + CHIP_GAP : edge - below;
      return { day: entry.day, shift: Math.min(0, room - CHIP - CHIP_GAP) };
    }
    below = chip;
  }
  return null;
}
