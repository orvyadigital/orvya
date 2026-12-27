import type { AlertCategory, MovementHearingSuggestion } from '@orvya/shared';

/** Ordem das categorias nas abas da página Notificações e no filtro do painel do sino. */
export const CATEGORY_ORDER: AlertCategory[] = [
  'PUBLICATION',
  'MOVEMENT',
  'LAWSUIT',
  'TASK',
  'CALENDAR',
  'FINANCIAL',
  'CUSTOMER_PORTAL',
  'INTEGRATION',
  'OTHER',
];

export interface AlertRow {
  id: string;
  category: AlertCategory;
  important: boolean;
  title: string;
  body: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
  movementMatterId?: string | null;
  contextLabel?: string | null;
  matter?: { id: string; title: string; cnjNumber: string | null } | null;
  hearingSuggestions?: MovementHearingSuggestion[];
}

export interface Counts {
  unread: number;
  important: number;
  byCategory: Record<string, number>;
}
