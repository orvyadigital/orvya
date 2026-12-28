import type { IconName } from '@/components/Icon';
import { colors, type Color } from '@/theme';
import type { Message, MessageStatus } from './types';

type SentStatus = Exclude<MessageStatus, 'RECEIVED'>;

export const STATUS: Record<SentStatus, { label: string; icon: IconName; color: Color }> = {
  SENDING: { label: 'Enviando', icon: 'clock', color: colors.muted },
  SENT: { label: 'Enviada', icon: 'check', color: colors.muted },
  DELIVERED: { label: 'Entregue', icon: 'check-double', color: colors.muted },
  READ: { label: 'Lida', icon: 'check-double', color: colors.link },
  PLAYED: { label: 'Ouvida', icon: 'check-double', color: colors.link },
  FAILED: { label: 'Não enviada', icon: 'exclamation-circle', color: colors.alert },
  UNCONFIRMED: { label: 'Envio não confirmado', icon: 'question-circle', color: colors.attention },
};

/** Situação de uma mensagem do escritório; a do cliente e a apagada não têm. */
export const statusOf = (message: Message): SentStatus | null =>
  message.direction === 'OUT' && !message.revoked && message.status !== 'RECEIVED' ? message.status : null;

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
export const isReactable = ({ revoked, status }: Message) =>
  !revoked && !['SENDING', 'FAILED', 'UNCONFIRMED'].includes(status);
