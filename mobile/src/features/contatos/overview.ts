import type { ActivityType } from '@orvya/shared';
import type { Href } from 'expo-router';
import type { IconName } from '@/components/Icon';
import { monthLabel, monthOf } from '@/lib/calendar';
import { date, dateTime, plural, splitDateTime } from '@/lib/format';
import type { CursorPage } from '@/lib/lists';
import type { Section } from './sections';

/** Visão geral do contato: o que está em aberto e a linha do tempo, com os textos do web. Nada aqui busca dados. */

interface Block<T> {
  /** Todos; `items` traz só os primeiros. */
  total: number;
  items: T[];
}

export interface OpenActivity {
  id: string;
  type: ActivityType;
  title: string;
  dueDate: string | null;
  startAt: string | null;
  allDay: boolean;
  overdue: boolean;
  responsibleName: string | null;
}

export interface OpenCharge {
  id: string;
  description: string;
  value: string;
  dueDate: string;
  overdue: boolean;
  /** Página de pagamento do cliente. */
  chargeUrl: string | null;
}

export interface OpenSignature {
  id: string;
  subject: string;
  statusLabel: string;
  waitingFor: string | null;
  sentAt: string | null;
  expiresAt: string | null;
}

/** GET /contacts/{id}/peek: o que está em aberto com o contato. */
export interface ContactPeek {
  /** Vazio para quem não acessa o financeiro. */
  charges: (Block<OpenCharge> & { value: string }) | null;
  /** Faltam numa API anterior. */
  activities?: Block<OpenActivity> & { overdue: number };
  signatures?: Block<OpenSignature>;
  /** Vazio sem conversa ou sem o WhatsApp. */
  whatsapp?: {
    id: string;
    lastMessageAt: string;
    lastPreview: string | null;
    lastDirection: 'IN' | 'OUT' | null;
    unread: number;
  } | null;
}

/** Quando a atividade vence ou acontece. */
export const whenOf = ({ dueDate, startAt, allDay }: Pick<OpenActivity, 'dueDate' | 'startAt' | 'allDay'>) =>
  dueDate && !(startAt && !allDay) ? date(dueDate) : startAt ? dateTime(startAt) : 'Sem data';

export const chargeText = (
  { description, value, dueDate, chargeUrl }: OpenCharge,
  money: (value: string) => string,
) =>
  `Olá! Segue o link para pagamento de ${description} (${money(value)}, vencimento ${date(dueDate)}): ${chargeUrl}`;

export type TimelineType =
  'WHATSAPP' | 'MESSAGE' | 'NOTE' | 'ACTIVITY' | 'DOCUMENT' | 'CHARGE' | 'SIGNATURE' | 'COMMENT';
export type TimelineKind = TimelineType | 'PAYMENT';

/** Item de GET /contacts/{id}/timeline. */
export interface TimelineItem {
  id: string;
  kind: TimelineKind;
  at: string;
  /** Dia sem hora (pagamento). */
  dateOnly: boolean;
  title: string;
  text: string | null;
  by: string | null;
  status: string | null;
  /** Registro que o item abre. */
  targetId: string;
  matter: { id: string; title: string } | null;
  /** WhatsApp: mensagens do dia e de quem é a última. */
  count?: number;
  direction?: 'IN' | 'OUT';
  value?: string;
  dueDate?: string | null;
}

export interface TimelinePage extends CursorPage<TimelineItem> {
  /** Tipos que a pessoa pode ver neste escritório. */
  types: TimelineType[];
}

export const TYPE_LABEL: Record<TimelineType, string> = {
  WHATSAPP: 'WhatsApp',
  MESSAGE: 'Mensagens enviadas',
  NOTE: 'Atendimentos',
  ACTIVITY: 'Atividades concluídas',
  DOCUMENT: 'Documentos',
  CHARGE: 'Cobranças',
  SIGNATURE: 'Assinaturas',
  COMMENT: 'Comentários',
};

export const TIMELINE_KIND: Record<TimelineKind, { label: string; icon: IconName }> = {
  WHATSAPP: { label: 'WhatsApp', icon: 'whatsapp' },
  MESSAGE: { label: 'Mensagem enviada', icon: 'paper-plane' },
  NOTE: { label: 'Atendimento', icon: 'user-sound' },
  ACTIVITY: { label: 'Atividade', icon: 'check-square' },
  DOCUMENT: { label: 'Documento', icon: 'file-alt' },
  CHARGE: { label: 'Cobrança criada', icon: 'receipt' },
  PAYMENT: { label: 'Pagamento recebido', icon: 'check-circle' },
  SIGNATURE: { label: 'Assinatura', icon: 'signature' },
  COMMENT: { label: 'Comentário', icon: 'comments' },
};

/** O que é, quantas mensagens, por quem e o vencimento, numa linha. */
export const detailsOf = ({ kind, count, by, dueDate }: TimelineItem) =>
  [
    TIMELINE_KIND[kind].label,
    count && plural(count, 'mensagem no dia', 'mensagens no dia'),
    by && `por ${by}`,
    dueDate && `vence em ${date(dueDate)}`,
  ]
    .filter(Boolean)
    .join(' · ');

/** Onde o item abre: a tela do registro ou, sem uma própria, a seção da ficha. */
export function targetOf({ kind, targetId }: TimelineItem): { href: Href } | { section: Section } {
  switch (kind) {
    case 'WHATSAPP':
      return { href: `/conversas/${targetId}` as Href };
    case 'NOTE':
      return { href: `/atendimentos/${targetId}` as Href };
    case 'ACTIVITY':
      return { href: `/atividades/${targetId}` as Href };
    case 'SIGNATURE':
      return { href: `/assinaturas/${targetId}` as Href };
    case 'CHARGE':
    case 'PAYMENT':
      return { href: `/financeiro/lancamentos/${targetId}` as Href };
    case 'MESSAGE':
      return { section: 'mensagens' };
    case 'DOCUMENT':
      return { section: 'documentos' };
    case 'COMMENT':
      return { section: 'comentarios' };
  }
}

/** Os itens por mês, do mais recente para o mais antigo, como vieram. */
export function byMonth(items: TimelineItem[]) {
  const months = new Map<string, TimelineItem[]>();
  for (const item of items) {
    const month = monthOf(item.dateOnly ? item.at : splitDateTime(item.at).date);
    months.set(month, [...(months.get(month) ?? []), item]);
  }
  return [...months].map(([key, data]) => ({ key, title: monthLabel(key), data }));
}
