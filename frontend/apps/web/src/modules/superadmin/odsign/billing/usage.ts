import type { BadgeTone } from '@orvya/ui';
import { date, plural } from '@/lib/format';
import type { OdsPage } from '../client';

// Pague pelo uso e excedente, como o ODSign entrega (`Components/Superadmin/usageActions.ts` de lá).

/** O que se cobra além dos envelopes: links curtos criados e finais personalizados do mês. */
export interface UsageExtra {
  key: 'link' | 'custom';
  quantity: number;
}
export interface UsageAccountRow {
  id: number;
  name: string;
  plan: string | null;
  /** null: já pagou por envelope, mas hoje não usa nenhum dos dois. */
  kind: 'usage' | 'overage' | null;
  envelopes: number;
  extras: UsageExtra[];
  amount: number;
  open: number;
  card: string | null;
  cap: number | null;
  paused: boolean;
}
export interface UsageInvoiceRow {
  id: number;
  account: string | null;
  account_id: number;
  kind: 'usage' | 'overage';
  month: string;
  envelopes: number;
  free: number;
  extras: UsageExtra[];
  total: number;
  status: 'open' | 'paid' | 'carried' | 'free' | 'waived';
  status_label: string;
  result_label: string | null;
  next_attempt_at: string | null;
  paid_at: string | null;
  late: boolean;
  invoice_url: string | null;
}
export type UsageView = 'accounts' | 'open' | 'late' | 'all';
export interface UsageOverview {
  view: UsageView;
  q: string;
  accounts: UsageAccountRow[];
  invoices: UsageInvoiceRow[];
  meta: OdsPage<unknown>['meta'];
  counts: Record<UsageView, number>;
  stats: {
    accounts: number;
    envelopes: number;
    open_value: number;
    late_value: number;
    late_count: number;
    paid_month: number;
  };
}

export const USAGE_KIND = { usage: 'Pague pelo uso', overage: 'Excedente' } as const;
const INVOICE_TONES: Record<UsageInvoiceRow['status'], BadgeTone> = {
  open: 'warning',
  paid: 'success',
  carried: 'neutral',
  free: 'neutral',
  waived: 'neutral',
};
export const invoiceSituation = (i: UsageInvoiceRow): { label: string; tone: BadgeTone } =>
  i.late ? { label: 'Vencida', tone: 'danger' } : { label: i.status_label, tone: INVOICE_TONES[i.status] };

export const envelopes = (n: number) => plural(n, 'envelope', 'envelopes');
export const extraName = (e: UsageExtra) =>
  e.key === 'link'
    ? plural(e.quantity, 'link curto', 'links curtos')
    : plural(e.quantity, 'final personalizado', 'finais personalizados');
/** "3 envelopes, 12 links curtos e 1 final personalizado"; sem envelopes, só os links. */
export const usedText = (n: number, extras: UsageExtra[]) =>
  new Intl.ListFormat('pt-BR').format([
    ...(n || !extras.length ? [envelopes(n)] : []),
    ...extras.map(extraName),
  ]);
/** "dezembro de 2026" a partir do primeiro dia do mês (aaaa-mm-01). */
export const monthName = (iso: string) =>
  new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${iso.slice(0, 10)}T12:00:00Z`),
  );
/** O que falta saber da fatura, numa linha: o resultado do cartão e a próxima tentativa, ou o dia do pagamento. */
export const invoiceProgress = (i: UsageInvoiceRow) =>
  i.status === 'open'
    ? [
        i.result_label,
        i.next_attempt_at ? `nova tentativa em ${date(i.next_attempt_at)}` : 'sem nova tentativa marcada',
      ]
        .filter(Boolean)
        .join(' · ')
    : i.paid_at
      ? `em ${date(i.paid_at)}`
      : '';
