import type { ConversationEvent, Message } from './api';
import { startsTurn } from './format';
import { snoozeTime } from './snooze';

export type TimelineItem =
  | {
      kind: 'message';
      id: string;
      at: string;
      message: Message;
      /** Primeira da sequência da mesma pessoa: leva a ponta do balão, o nome e o avatar. */
      first: boolean;
    }
  | { kind: 'event'; id: string; at: string; event: ConversationEvent };

const begins = (m: Message, before: Message | undefined) =>
  startsTurn(m, before) || (m.authorId ?? m.author ?? null) !== (before?.authorId ?? before?.author ?? null);

/**
 * As mensagens com as notas e os registros no lugar deles. Com mensagens antigas ainda por carregar, o que é anterior à
 * primeira da tela espera: entraria no lugar errado.
 */
export function mergeTimeline(
  messages: Message[],
  events: ConversationEvent[],
  { complete, records }: { complete: boolean; records: boolean },
): TimelineItem[] {
  const time = (iso: string) => new Date(iso).getTime();
  const from = complete || !messages.length ? -Infinity : time(messages[0]!.sentAt);
  const waiting = events.filter((e) => (records || e.type === 'NOTE') && time(e.at) >= from);
  const merged: (Message | ConversationEvent)[] = [];
  let next = 0;
  // A ordem das mensagens é a do servidor; só os registros procuram lugar entre elas.
  for (const message of messages) {
    while (next < waiting.length && time(waiting[next]!.at) < time(message.sentAt))
      merged.push(waiting[next++]!);
    merged.push(message);
  }
  merged.push(...waiting.slice(next));
  const isMessage = (x: Message | ConversationEvent | undefined): x is Message => !!x && 'sentAt' in x;
  const talk = (x: Message | ConversationEvent | undefined) =>
    isMessage(x) && x.type !== 'notice' ? x : undefined;
  return merged.map((x, n) => {
    if (!isMessage(x)) return { kind: 'event', id: x.id, at: x.at, event: x };
    return {
      kind: 'message',
      id: x.id,
      at: x.sentAt,
      message: x,
      first: begins(x, talk(merged[n - 1])),
    };
  });
}

/** O registro em uma frase. */
export function eventText(e: ConversationEvent): string {
  const who = e.by?.name;
  switch (e.type) {
    case 'ASSIGNED':
      if (!e.to) return who ? `${who} tirou o responsável da conversa` : 'A conversa ficou sem responsável';
      if (e.to.id === e.by?.id) return `${who} assumiu a conversa`;
      return who ? `${who} passou a conversa para ${e.to.name}` : `A conversa passou para ${e.to.name}`;
    case 'CLOSED':
      return who ? `${who} fechou a conversa` : 'A conversa foi fechada';
    case 'REOPENED':
      if (who) return `${who} reabriu a conversa`;
      return e.reason === 'UNSENT'
        ? 'A conversa reabriu porque um envio falhou ou ficou sem confirmação'
        : 'A conversa reabriu com uma nova mensagem';
    case 'SNOOZED':
      return `${who ?? 'O escritório'} adiou a conversa${e.until ? ` para ${snoozeTime(e.until, new Date(e.at))}` : ''}`;
    case 'WOKE':
      if (who) return `${who} trouxe a conversa de volta`;
      if (e.reason === 'UNSENT') return 'A conversa voltou porque um envio falhou ou ficou sem confirmação';
      return e.reason === 'MESSAGE'
        ? 'A conversa voltou com uma nova mensagem'
        : 'A conversa voltou do adiamento';
    case 'PRIORITY':
      return `${who ?? 'O escritório'} marcou a conversa como prioridade`;
    case 'UNPRIORITY':
      return `${who ?? 'O escritório'} tirou a prioridade da conversa`;
    default:
      return e.body ?? '';
  }
}

/** A conversa carregada em texto, para colar ou guardar. As notas não entram: são só da equipe. `gap`: o que faltou. */
export function transcriptOf(
  name: string,
  messages: Message[],
  label: (m: Message) => string,
  gap?: string,
): string {
  const stamp = (iso: string) =>
    new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  return [
    `Conversa com ${name} no WhatsApp`,
    ...(gap ? [gap] : []),
    '',
    ...messages
      .filter((m) => m.type !== 'notice')
      .map(
        (m) =>
          `[${stamp(m.sentAt)}] ${m.direction === 'OUT' ? (m.sentBy ?? 'Escritório') : (m.author ?? name)}: ${label(m)}`,
      ),
    '',
  ].join('\n');
}
