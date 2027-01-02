import { useQuery } from '@tanstack/react-query';
import type { BadgeTone } from '@/components/Badge';
import { api } from '@/lib/api';
import { hasActiveCharge, isIssuedBy, isOpenCharge, type ChargeAccount, type ChargeFields } from './charges';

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
    account: { id: string; name: string } & ChargeAccount;
  } | null;
  honoraries: (BillLine & { dueDate: string | null })[];
  expenses: (BillLine & { date: string })[];
}

export interface BillsList {
  items: Bill[];
  count: number;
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

/** Cobrança em aberto de um serviço que a conta da fatura não usa mais: a mesma conferência que o servidor faz na baixa. */
export const hasDetachedCharge = (bill: BillDetail) =>
  isOpenCharge(bill) && !isIssuedBy(bill, bill.entry?.account);

/** Paga pela cobrança, também a contestada e a que espera o estorno: só a devolução do valor reabre a fatura. */
export const isBillPaidByCharge = (bill: BillDetail) =>
  bill.status === 'PAID' && hasActiveCharge(bill) && !isOpenCharge(bill);

/** O que a pessoa pode fazer com a fatura. */
export function billAbilities(bill: BillDetail, readOnly: boolean) {
  const can = (allowed: boolean) => !readOnly && allowed;
  const open = isOpenBill(bill);
  const free = open && !hasActiveCharge(bill);
  const issues = !!bill.entry?.account.chargeEnabled;
  return {
    // Com a cobrança em aberto o cliente poderia pagar duas vezes: ela sai antes. A que não dá para cancelar por aqui só avisa.
    pay: can(open && (!isOpenCharge(bill) || hasDetachedCharge(bill))),
    cancel: can(free),
    reopen: can(bill.status === 'PAID' && !isBillPaidByCharge(bill)),
    issueCharge: can(free && issues),
    cancelCharge: can(open && isOpenCharge(bill) && issues),
  };
}
