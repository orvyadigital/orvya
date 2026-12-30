import type { IconName } from '@/components/Icon';
import { colors, type Color } from '@/theme';
import type { Conversation, Message, MessageStatus } from './types';

type SentStatus = Exclude<MessageStatus, 'RECEIVED'>;

/** Os mesmos sinais do balão e da lista no app web; o azul é o de "lida", na cor do Orvya. */
export const STATUS: Record<SentStatus, { label: string; icon: IconName; color: Color }> = {
  SENDING: { label: 'Enviando', icon: 'sending', color: colors.muted },
  SENT: { label: 'Enviada', icon: 'sent', color: colors.muted },
  DELIVERED: { label: 'Entregue', icon: 'delivered', color: colors.muted },
  READ: { label: 'Lida', icon: 'delivered', color: colors.link },
  PLAYED: { label: 'Ouvida', icon: 'delivered', color: colors.link },
  FAILED: { label: 'Não enviada', icon: 'unsent', color: colors.alert },
  UNCONFIRMED: { label: 'Envio não confirmado', icon: 'unsure', color: colors.attention },
};

/** Situação de uma mensagem do escritório; a do cliente e a apagada não têm. */
export const statusOf = (message: Message): SentStatus | null =>
  message.direction === 'OUT' && !message.revoked && message.status !== 'RECEIVED' ? message.status : null;

/** A situação da última mensagem de uma conversa, para a lista, quando foi o escritório que a enviou. */
export const lastStatusOf = ({ lastMessage }: Conversation): SentStatus | null =>
  lastMessage?.direction === 'OUT' && lastMessage.type !== 'revoked' && lastMessage.status !== 'RECEIVED'
    ? lastMessage.status
    : null;

/** Aviso do grupo ("Ana saiu"), no meio da conversa: não é de ninguém, e não se responde nem se reage a ele. */
export const isNotice = ({ type, direction }: Pick<Message, 'type' | 'direction'>) =>
  type === 'notice' || direction === 'NONE';

export const isSound = (type: string) => type === 'voice' || type === 'audio';

/** Quem escreveu pelo escritório ou, num grupo, pelo outro lado: aparece na primeira mensagem de cada sequência. */
export const senderOf = ({ origin, sentBy, author }: Message): string | null =>
  origin === 'AI'
    ? 'Orvya IA'
    : origin === 'PHONE'
      ? 'Pelo celular'
      : origin === 'OFFICE'
        ? sentBy
        : (author ?? null);

/** A reação vale para o que chegou ao cliente ou veio dele. */
export const isReactable = ({ revoked, status, type, direction }: Message) =>
  !revoked && !isNotice({ type, direction }) && !['SENDING', 'FAILED', 'UNCONFIRMED'].includes(status);
