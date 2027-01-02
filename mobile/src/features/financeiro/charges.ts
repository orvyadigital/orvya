import { CHARGE_STATUS_LABEL } from '@orvya/shared';
import { ApiError, unconfirmed } from '@/lib/errors';

/** Cobrança (boleto e Pix) de um lançamento ou de uma fatura: os dois registros guardam os mesmos campos. */
export interface ChargeFields {
  chargeExternalId: string | null;
  chargeStatus: string | null;
  /** Página de pagamento do cliente. */
  chargeUrl: string | null;
  boletoUrl: string | null;
  /** Linha digitável. */
  identificationField: string | null;
  pixPayload: string | null;
  /** Serviço que emitiu a cobrança. */
  chargeProvider?: string | null;
  /** Fim da validade do Pix. A fatura não o informa. */
  pixExpiresAt?: string | null;
}

/** O que a conta do lançamento ou da fatura diz sobre as cobranças. */
export interface ChargeAccount {
  chargeEnabled: boolean;
  chargeProvider?: string | null;
}

/** As cobranças são consultadas e emitidas fora do Orvya: a resposta pode levar mais de um minuto. */
export const SLOW_CHARGES = 90_000;

// As listas são as do servidor: fora delas, a tela ofereceria o que ele recusa.
/** Cobrança que não vale mais: o cliente não paga por ela, e outra pode ser emitida. */
const DEAD = ['CANCELED', 'DELETED', 'REFUNDED'];
const OPEN = ['PENDING', 'OVERDUE', 'AWAITING_RISK_ANALYSIS', 'DUNNING_REQUESTED'];
const PAID = ['RECEIVED', 'CONFIRMED', 'RECEIVED_IN_CASH', 'DUNNING_RECEIVED'];
/** Paga e contestada pelo cliente: a baixa vale até o valor ser devolvido. */
const CONTESTED = ['CHARGEBACK_REQUESTED', 'CHARGEBACK_DISPUTE', 'AWAITING_CHARGEBACK_REVERSAL'];
/** Paga, com o estorno pedido e ainda não feito. */
const REFUNDING = ['REFUND_REQUESTED', 'REFUND_IN_PROGRESS'];

export const hasCharge = (record: ChargeFields) =>
  !!(record.chargeStatus || record.chargeUrl || record.identificationField || record.pixPayload);

/** Há uma cobrança valendo: o cliente ainda pode pagar por ela, ou já pagou. */
export const hasActiveCharge = (record: ChargeFields) =>
  !!record.chargeExternalId && !DEAD.includes(record.chargeStatus ?? '');

export const isPaidByCharge = (record: ChargeFields) =>
  !!record.chargeExternalId && [...PAID, ...CONTESTED].includes(record.chargeStatus ?? '');

/** O que o cliente pagou está no saldo da conta: fica até o valor ser devolvido. */
export const isPaymentInBalance = (record: ChargeFields) =>
  [...PAID, ...CONTESTED, ...REFUNDING].includes(record.chargeStatus ?? '');

/** O banco recusa o Pix copiado depois da validade. */
export const isPixExpired = ({ pixExpiresAt }: Pick<ChargeFields, 'pixExpiresAt'>, now: number) =>
  !!pixExpiresAt && Date.parse(pixExpiresAt) < now;

/** O cliente ainda pode pagar. */
export const isOpenCharge = (record: ChargeFields) =>
  !!record.chargeExternalId && OPEN.includes(record.chargeStatus ?? 'PENDING');

/** As contas mais antigas não guardam o serviço: é o mesmo padrão do servidor. */
const providerOf = (record: { chargeProvider?: string | null }) => record.chargeProvider ?? 'ASAAS';

/** A conta ainda usa o serviço que emitiu a cobrança: só assim ela é cancelada por aqui e o pagamento dela é reconhecido. */
export const isIssuedBy = (record: ChargeFields, account: ChargeAccount | undefined) =>
  !!account?.chargeEnabled && providerOf(account) === providerOf(record);

const LABEL: Record<string, string> = {
  ...CHARGE_STATUS_LABEL,
  CHARGEBACK_REQUESTED: 'Contestada pelo cliente',
  CHARGEBACK_DISPUTE: 'Em contestação',
  CANCELED: 'Cancelada',
  DELETED: 'Removida',
};
export const chargeStatusLabel = (status: string | null) =>
  (status && LABEL[status]) || 'Situação não informada';

export const chargeTone = (status: string | null) =>
  PAID.includes(status ?? '')
    ? 'success'
    : status === 'OVERDUE'
      ? 'danger'
      : status === 'PENDING' || !status
        ? 'info'
        : 'neutral';

/** Textos do app para as recusas que o servidor explica com nomes de serviços ou de telas que só existem no web. */
const BY_CODE: Record<string, string> = {
  ENTRY_HAS_CHARGE:
    'Este lançamento tem uma cobrança em aberto. Cancele a cobrança antes de alterar ou dar baixa.',
  BILL_HAS_CHARGE: 'Esta fatura tem uma cobrança em aberto. Cancele a cobrança antes.',
  ACCOUNT_NOT_CREDENTIALED: 'Esta conta não emite cobranças. Fale com o administrador do escritório.',
  CHARGE_IN_PROGRESS: 'A cobrança já está sendo emitida. Aguarde e atualize a tela.',
  CHARGE_INTEREST_LIMIT:
    'Os juros padrão desta conta passam de 9,9% ao mês, o máximo nas cobranças dela. Ajuste os padrões de cobrança da conta pelo computador e emita de novo.',
  UPSTREAM_ERROR: 'O serviço de cobrança não respondeu agora. Tente novamente em instantes.',
  ASAAS_RATE_LIMITED: 'Muitas consultas em pouco tempo. Tente de novo em alguns minutos.',
  EFI_RATE_LIMITED: 'Muitas consultas em pouco tempo. Tente de novo em alguns minutos.',
};
// ENTRY_HAS_CHARGE também vem das ocorrências seguintes de uma série mensal, e ali a saída é outra.
const SERIES = /^Há lançamentos futuros/;
const PROVIDER = /\bprovedor(?: de cobrança)?\b/g;
// `\b` não separa depois de "í"; o que vem adiante evita "definir" e "benefício".
const TECHNICAL = /asaas|ef[ií](?![a-zà-ú])|efipay|gerencianet|webhook|sandbox|client_?id|\bapi\b|provedor/i;

/** O motivo e a saída que o servidor deu, com as palavras do app. Só a falta de resposta pede para tentar de novo. */
function neutralText(error: ApiError): string {
  if (error.code === 'ENTRY_HAS_CHARGE' && SERIES.test(error.message))
    return 'Há lançamentos futuros com cobrança em aberto ou gerados por fatura. Cancele as cobranças ou escolha somente este lançamento.';
  if (BY_CODE[error.code]) return BY_CODE[error.code];
  const text = error.message.replace(PROVIDER, 'serviço de cobrança');
  if (!TECHNICAL.test(text)) return text;
  return error.status >= 500
    ? BY_CODE.UPSTREAM_ERROR
    : 'O serviço de cobrança recusou a operação. Confira os dados do cliente e da conta.';
}

/** O mesmo erro, com o texto neutro. Os erros por campo e os que não vieram do servidor seguem como estão. */
export function neutralError(error: unknown): unknown {
  if (!(error instanceof ApiError)) return error;
  return new ApiError(error.status, error.code, neutralText(error), error.details, error.requestId);
}

/** Erro de um lançamento, honorário ou cobrança nova: pede para conferir quando a resposta não chegou. */
export const creationError = (error: unknown): unknown => neutralError(unconfirmed(error));
