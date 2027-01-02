import { useQuery } from '@tanstack/react-query';
import { ENTRY_IN_KIND_LABEL, ENTRY_OUT_KIND_LABEL } from '@orvya/shared';
import type { BadgeTone } from '@/components/Badge';
import { api } from '@/lib/api';
import { endOfMonth, startOfMonth } from '@/lib/calendar';
import {
  hasActiveCharge,
  isIssuedBy,
  isOpenCharge,
  isPaidByCharge,
  isPaymentInBalance,
  type ChargeAccount,
  type ChargeFields,
} from './charges';
import { sameMoney } from './money';

export type Direction = 'IN' | 'OUT';
export type EntryStatus = 'settled' | 'pending' | 'overdue';

export interface EntryAttachment {
  /** Marca estável do arquivo: a posição muda quando outro anexo é excluído. */
  id: string;
  index: number;
  name: string;
}

/** Item de GET /financial/entries. As datas são dias, à meia-noite em UTC. */
export interface Entry extends ChargeFields {
  id: string;
  direction: Direction;
  kind: string;
  settled: boolean;
  dueDate: string;
  settledAt: string | null;
  /** Vazio nas transferências e nas tarifas lançadas pelo próprio sistema. */
  counterpart: { id: string; name: string } | null;
  description: string;
  /** Sempre positivo: quem diz se entrou ou saiu é `direction`. */
  value: string;
  documentNumber: string | null;
  attachments: EntryAttachment[];
  categoryId: string;
  category: { id: string; name: string; color: string };
  costCenterId: string | null;
  costCenter: { id: string; name: string } | null;
  accountId: string;
  account: { id: string; name: string } & ChargeAccount;
  matterId: string | null;
  /** Vazio também quando a pessoa não pode ver o processo; `matterId` continua preenchido. */
  matter: { id: string; title: string } | null;
  /** A série mensal ainda gera novas ocorrências. */
  recurringMonthly: boolean;
  recurrenceGroupId: string | null;
  billId: string | null;
  isTransfer: boolean;
  /** Calculado pelo servidor, com o hoje de São Paulo. */
  status: EntryStatus;
  /** A conta não usa mais o serviço que emitiu a cobrança em aberto: não há como cancelá-la nem reconhecer o pagamento dela. */
  chargeDetached?: boolean;
  /** O que o cliente pagou pela cobrança. */
  chargePaidValue?: string | null;
}

/** GET /financial/entries/{id}. */
export interface EntryDetail extends Entry {
  bill: { id: string; number: number } | null;
}

export const entryKey = (id: string) => ['financial', 'entry', id] as const;

export const useEntry = (id: string, enabled = true) =>
  useQuery({
    queryKey: entryKey(id),
    queryFn: ({ signal }) => api.get<EntryDetail>(`/financial/entries/${id}`, undefined, { signal }),
    enabled,
  });

/** Ainda se repete todo mês. Encerrada a série, os que sobraram continuam no grupo, mas nenhum outro é gerado. */
export const isMonthly = (entry: Entry) => !!entry.recurrenceGroupId && entry.recurringMonthly;

/** Lançamentos com vencimento no mês. */
export const monthRange = (month: string) => ({ from: startOfMonth(month), to: endOfMonth(month) });

export const dayOf = (value: string) => value.slice(0, 10);

const STATUS: Record<EntryStatus, { tone: BadgeTone } & Record<Direction, string>> = {
  settled: { tone: 'success', IN: 'Recebida', OUT: 'Paga' },
  pending: { tone: 'warning', IN: 'A receber', OUT: 'A pagar' },
  overdue: { tone: 'danger', IN: 'Vencida', OUT: 'Vencida' },
};
export const entryStatus = ({ status, direction }: Pick<Entry, 'status' | 'direction'>) => ({
  label: STATUS[status][direction],
  tone: STATUS[status].tone,
});

export const kindLabels = (direction: Direction) =>
  direction === 'IN' ? ENTRY_IN_KIND_LABEL : ENTRY_OUT_KIND_LABEL;

/** "Marcar como recebida" ou "Marcar como paga". */
export const settleLabel = (direction: Direction) =>
  direction === 'IN' ? 'Marcar como recebida' : 'Marcar como paga';

// A tarifa de uma cobrança paga é lançada pelo servidor, com o nome do serviço e um número interno no documento.
const FEE = /^Tarifa (?:Asaas|Efí Bank|do provedor) — /;
export const entryTitle = ({ description }: Pick<Entry, 'description'>) =>
  description.replace(FEE, 'Tarifa bancária — ');
export const entryDocument = ({ documentNumber }: Pick<Entry, 'documentNumber'>) =>
  documentNumber && !/^[a-z]+-fee:/.test(documentNumber) ? documentNumber : null;

/**
 * A cobrança impede baixa, exclusão e mudança de valor, vencimento, conta e contato, até ser cancelada. A de um serviço que a
 * conta não usa mais só avisa, como no servidor: senão o lançamento ficaria sem saída.
 */
export const isLockedByCharge = (entry: Entry) => hasActiveCharge(entry) && isIssuedBy(entry, entry.account);

/** Baixado pelo pagamento da cobrança, mesmo que contestado depois: só o estorno dela reabre o lançamento, e a fatura dele. */
export const isSettledByCharge = (entry: Entry) =>
  entry.settled && isPaidByCharge(entry) && (isLockedByCharge(entry) || !!entry.billId);

/** O que entrou, quando difere do lançamento (multa, juros ou desconto da cobrança): é o valor do saldo da conta. */
export function paidValue(entry: Entry) {
  const paid = entry.settled && isPaymentInBalance(entry) ? entry.chargePaidValue : null;
  return paid && Number(paid) > 0 && !sameMoney(paid, entry.value) ? paid : null;
}

/** O que a pessoa pode fazer com o lançamento: as recusas do servidor viram ações que não aparecem. */
export function entryAbilities(entry: Entry, readOnly: boolean) {
  const can = (allowed: boolean) => !readOnly && allowed;
  const locked = isLockedByCharge(entry);
  const paid = isPaidByCharge(entry);
  return {
    edit: can(!entry.isTransfer),
    remove: can(!entry.billId && !locked && !paid),
    settle: can(!entry.isTransfer && !entry.settled && (!locked || paid)),
    unsettle: can(!entry.isTransfer && entry.settled && !isSettledByCharge(entry)),
    issueCharge: can(
      entry.direction === 'IN' &&
        !entry.settled &&
        !hasActiveCharge(entry) &&
        entry.account.chargeEnabled &&
        !!entry.counterpart,
    ),
    // A conta que deixou de emitir cobranças também não cancela as antigas.
    cancelCharge: can(isOpenCharge(entry) && entry.account.chargeEnabled),
  };
}
