import type { AlertCategory, MovementHearingSuggestion } from '@orvya/shared';

/** Notificação de GET /alerts, com o vínculo já conferido pelo servidor. */
export interface AlertRow {
  id: string;
  /** Uma categoria nova do servidor não pode quebrar a lista: `DOCUMENT` já chega e não está entre as do web. */
  category: AlertCategory | (string & {});
  important: boolean;
  title: string;
  /** Andamentos vêm sem corte: o texto pode ser muito longo. */
  body: string | null;
  link: string | null;
  readAt: string | null;
  /** Quando a pessoa a excluiu; vazio fora da lixeira. */
  trashedAt?: string | null;
  /** Muda quando chegam novos andamentos ao mesmo aviso; por isso acompanha o pedido de marcar como lida. */
  createdAt: string;
  /** Processo do aviso de andamentos. */
  movementMatterId?: string | null;
  contextLabel?: string | null;
  matter?: { id: string; title: string; cnjNumber: string | null } | null;
  hearingSuggestions?: MovementHearingSuggestion[];
}

/** GET /alerts/counts. */
export interface AlertCounts {
  unread: number;
  /** Importantes ainda não lidas. */
  important: number;
  byCategory: Record<string, number>;
  /** Não lidas nos outros escritórios da pessoa, para o número do ícone. Um servidor anterior não manda. */
  otherOffices?: number;
}
