import type { BadgeTone } from '@/components/Badge';

export type MessageChannel = 'EMAIL' | 'WHATSAPP';

/** Item de GET /messages. */
export interface ContactMessage {
  id: string;
  channel: MessageChannel;
  toAddress: string;
  subject: string | null;
  body: string;
  createdAt: string;
  status: string;
  sentBy: { id: string; name: string | null };
  contact: { id: string; name: string | null };
  matter: { id: string; title: string } | null;
}

/** Endereços do cadastro e processos do contato que a pessoa vê. */
export interface MessageContext {
  contact: { id: string; name: string };
  /** O cliente pediu para não receber e-mails. */
  optOutAt: string | null;
  emails: { address: string; blocked: 'OPT_OUT' | 'SUPPRESSED' | null }[];
  /** Só os números que o WhatsApp aceita. */
  phones: { number: string; type: string | null }[];
  matters: { id: string; title: string; cnjNumber: string | null }[];
}

export const CHANNEL_LABEL: Record<MessageChannel, string> = { EMAIL: 'E-mail', WHATSAPP: 'WhatsApp' };

const UNKNOWN = { label: 'Sem situação', tone: 'neutral' } as const;

const STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  QUEUED: { label: 'Na fila', tone: 'info' },
  SENDING: { label: 'Enviando', tone: 'info' },
  SENT: { label: 'Enviado', tone: 'success' },
  FAILED: { label: 'Falhou', tone: 'danger' },
  CANCELED: { label: 'Não enviado', tone: 'neutral' },
  BOUNCED: { label: 'Voltou', tone: 'danger' },
  // WhatsApp: o Orvya abre a conversa; quem envia é a pessoa.
  OPENED: { label: 'Conversa aberta', tone: 'success' },
};

export const messageStatus = (status: string) => STATUS[status] ?? UNKNOWN;
