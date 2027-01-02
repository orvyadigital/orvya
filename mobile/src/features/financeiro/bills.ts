import { useQuery } from '@tanstack/react-query';
import type { BadgeTone } from '@/components/Badge';
import { api } from '@/lib/api';
import { hasActiveCharge, isOpenCharge, isPaidByCharge, type ChargeFields } from './charges';

export type BillStatus = 'OPEN' | 'OVERDUE' | 'PAID' | 'CANCELED';

/** Item de GET /financial/bills. As datas são dias, à meia-noite em UTC. */
export interface Bill extends ChargeFields {
  id: string;
  number: number;
  client: { id: string; name: string };
  issueDate: string;
  dueDate: string;
  grossValue: string;
  /** Bruto menos as retenções: o que o cliente paga. */
  netValue: string;
  status: BillStatus;
  paidAt: string | null;
}

interface BillLine {
  id: string;
  description: string;
  value: string;
  /** Vazio também quando a pessoa não pode ver o processo. */
  matter: { id: string; title: string } | null;
}

/** GET /financial/bills/{id}. Cancelada, a fatura fica sem itens. */
export interface BillDetail extends Bill {
  notes: string | null;
  taxes: {
    simplesNacional: boolean;
    items: { name: string; pct: number; value: string; applied: boolean }[];
  } | null;
  entry: {
    id: string;
    accountId: string;
    account: { id: string; name: string; chargeEnabled: boolean; chargeProvider?: string | null };
  } | null;
  honoraries: (BillLine & { dueDate: string | null })[];
  expenses: (BillLine & { date: string })[];
}

export interface BillsList {
  items: Bill[];
  /** Sem as canceladas; `paid` é o líquido das pagas. */
  totals: { net: string; paid: string };
}

export const billKey = (id: string) => ['financial', 'bill', id] as const;

export const useBill = (id: string) =>
  useQuery({
    queryKey: billKey(id),
    queryFn: ({ signal }) => api.get<BillDetail>(`/financial/bills/${id}`, undefined, { signal }),
  });

export const BILL_TONE: Record<BillStatus, BadgeTone> = {
  OPEN: 'info',
  OVERDUE: 'danger',
  PAID: 'success',
  CANCELED: 'neutral',
};

export const isOpenBill = ({ status }: Pick<Bill, 'status'>) => status === 'OPEN' || status === 'OVERDUE';

/** As contas mais antigas não guardam o serviço: é o mesmo padrão do servidor. */
const providerOf = (record: { chargeProvider?: string | null }) => record.chargeProvider ?? 'ASAAS';

/** Cobrança em aberto de um serviço que a conta da fatura não usa mais: a mesma conferência que o servidor faz na baixa. */
export function hasDetachedCharge(bill: BillDetail) {
  const account = bill.entry?.account;
  return isOpenCharge(bill) && !(account?.chargeEnabled && providerOf(account) === providerOf(bill));
}

/** O que a pessoa pode fazer com a fatura. */
export function billAbilities(bill: BillDetail, readOnly: boolean) {
  const can = (allowed: boolean) => !readOnly && allowed;
  const free = isOpenBill(bill) && !hasActiveCharge(bill);
  const issues = !!bill.entry?.account.chargeEnabled;
  return {
    // Com a cobrança em aberto o cliente poderia pagar duas vezes: ela sai antes. A que não dá para cancelar por aqui só avisa.
    pay: can(free || (isOpenBill(bill) && hasDetachedCharge(bill))),
    cancel: can(free),
    reopen: can(bill.status === 'PAID' && !isPaidByCharge(bill)),
    issueCharge: can(free && issues),
    cancelCharge: can(isOpenBill(bill) && isOpenCharge(bill) && issues),
  };
}
