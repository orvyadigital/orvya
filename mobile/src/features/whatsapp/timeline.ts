import { dayTitle, startsTurn } from '@orvya/shared/whatsapp';
import type { Outgoing } from './outbox';
import type { Message } from './types';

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
    const day = dayTitle(message.sentAt);
    return {
      key: message.clientId ?? message.id,
      message,
      // Num grupo, cada pessoa que escreve começa a própria sequência.
      first: startsTurn(message, before) || (message.author ?? null) !== (before?.author ?? null),
      last: true,
      day: !before || dayTitle(before.sentAt) !== day ? day : null,
      unread: unreadFrom?.id === message.id ? unreadFrom.count : 0,
    };
  });
  outbox
    .filter(({ clientId }) => !known.has(clientId))
    .forEach((pending, index) => {
      const last = messages.at(-1);
      const day = dayTitle(pending.createdAt);
      entries.push({
        key: pending.clientId,
        pending,
        first: index === 0 && last?.origin !== 'OFFICE',
        last: true,
        day: index === 0 && (!last || dayTitle(last.sentAt) !== day) ? day : null,
        unread: 0,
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
