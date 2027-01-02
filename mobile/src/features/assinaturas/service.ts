import { api, ApiError, type Query, type RequestOptions } from '@/lib/api';
import { isOffline } from '@/lib/errors';
import type { EnvelopeDetail } from './types';

/**
 * Chamadas da assinatura digital. As recusas chegam com a marca do serviço de assinaturas e com termos dele: aqui cada
 * código vira um texto do app, e tudo o que mostra o erro (telas e avisos) já o recebe pronto.
 */

const PROVIDER = /od[\s-]?sign/i;
const PAUSED = 'As assinaturas estão pausadas. Um administrador precisa refazer a conexão pelo computador.';

const MESSAGES: Record<string, string> = {
  FEATURE_DISABLED: 'A assinatura digital não está disponível para o seu escritório.',
  ODSIGN_NOT_CONNECTED: 'A assinatura digital ainda não foi ativada no escritório. Fale com o administrador.',
  ODSIGN_RECONNECT_REQUIRED: PAUSED,
  ODSIGN_UNAUTHORIZED: PAUSED,
  ODSIGN_ACCOUNT_INACTIVE:
    'As assinaturas estão pausadas no momento. Fale com o administrador do escritório.',
  ODSIGN_FORBIDDEN: 'Esta operação não está disponível para o escritório.',
  ODSIGN_NOT_FOUND: 'Envelope não encontrado.',
  ODSIGN_ENVELOPE_NOT_FOUND: 'Envelope não encontrado.',
  ODSIGN_VALIDATION: 'Revise os dados do envelope e tente de novo.',
  ODSIGN_RATE_LIMITED: 'Muitas solicitações em pouco tempo. Tente de novo em instantes.',
  ODSIGN_UNAVAILABLE: 'O serviço de assinaturas não respondeu. Tente novamente em instantes.',
  ODSIGN_TIMEOUT: 'O serviço de assinaturas não respondeu a tempo. Atualize a lista antes de tentar de novo.',
  ODSIGN_OAUTH_UNAVAILABLE: 'A assinatura digital está indisponível no momento. Fale com o suporte.',
  ODSIGN_DELETE_IN_PROGRESS:
    'Envelopes em curso precisam ser anulados antes de sair do Orvya. Informe o motivo da anulação.',
};

/** Texto vindo do serviço, sem a marca dele; `null` quando ela aparece. */
export const withoutProvider = (text: string | null | undefined) =>
  text && !PROVIDER.test(text) ? text : null;

/** O mesmo erro, com o texto do app. `missing` é o texto do 404, que nos arquivos não fala do envelope. */
export function neutralError(error: unknown, missing?: string): unknown {
  if (!(error instanceof ApiError)) return error;
  const { status, code, details, requestId } = error;
  const pending = details?.fieldErrors?.map((field) => withoutProvider(field.message)).find(Boolean);
  const message =
    (code === 'ODSIGN_NOT_FOUND' && missing) ||
    (code === 'ODSIGN_VALIDATION' && pending) ||
    MESSAGES[code] ||
    withoutProvider(error.message) ||
    MESSAGES.ODSIGN_UNAVAILABLE;
  // Só os erros de campo do próprio Orvya voltam ao formulário.
  return new ApiError(status, code, message, code.startsWith('ODSIGN_') ? undefined : details, requestId);
}

const neutral = <T>(request: Promise<T>): Promise<T> =>
  request.catch((error: unknown) => {
    throw neutralError(error);
  });

/** O servidor consulta o serviço na hora, com até três tentativas de 20 segundos; enviar e anular levam até 60. */
const TIMEOUT = 75_000;

export const signatures = {
  get: <T>(path: string, query?: Query, options?: Omit<RequestOptions, 'query'>) =>
    neutral(api.get<T>(`/odsign${path}`, query, { timeout: TIMEOUT, ...options })),
  post: <T>(path: string, body?: unknown) =>
    neutral(api.post<T>(`/odsign${path}`, body, { timeout: TIMEOUT })),
  patch: <T>(path: string, body: unknown) =>
    neutral(api.patch<T>(`/odsign${path}`, body, { timeout: TIMEOUT })),
  del: <T>(path: string, body?: unknown) => neutral(api.del<T>(`/odsign${path}`, body, { timeout: TIMEOUT })),
};

/** Os 503 que chegam com o pedido já em andamento; a manutenção e os demais vêm antes dele. */
const INTERRUPTED = ['HTTP_ERROR', 'DATABASE_BUSY', 'SERVICE_UNAVAILABLE'];

/** Sem a resposta do Orvya ou do serviço, ou com falha no meio, o pedido pode ter sido atendido. A regra é a do web. */
function unanswered(error: unknown): boolean {
  if (!(error instanceof ApiError)) return isOffline(error) && error.maybeSaved;
  if (error.status === 503) return INTERRUPTED.includes(error.code);
  return error.code === 'ODSIGN_UNAVAILABLE' || (error.status >= 500 && !error.code.startsWith('ODSIGN_'));
}

const UNCONFIRMED = {
  send: 'Não foi possível confirmar o envio. O convite pode ter saído: confira o histórico do envelope antes de repetir.',
  resend:
    'Não foi possível confirmar o reenvio. O convite pode ter saído: confira o histórico do envelope antes de repetir.',
  void: 'Não foi possível confirmar a anulação. Ela pode ter valido: confira o histórico do envelope antes de repetir.',
};

/** Erro de enviar, reenviar ou anular: no resultado incerto, manda conferir antes de repetir. A recusa segue igual. */
export const actionError = (error: unknown, action: keyof typeof UNCONFIRMED): unknown =>
  unanswered(error) ? new ApiError(0, 'UNCONFIRMED', UNCONFIRMED[action]) : error;

/** O envelope conferido agora no serviço; sem resposta, `null`: a cópia do Orvya pode estar atrasada. */
export const reread = (id: string) =>
  signatures.get<EnvelopeDetail>(`/envelopes/${id}`).then(
    (envelope) => (envelope.stale ? null : envelope),
    () => null,
  );

/** Envia o rascunho. Sem resposta, o envelope é relido: fora do rascunho, o envio deu certo. */
export const sendDraft = (id: string) =>
  signatures.post<EnvelopeDetail>(`/envelopes/${id}/send`).catch(async (error: unknown) => {
    const now = unanswered(error) ? await reread(id) : null;
    if (now && now.status !== 'created') return now;
    throw actionError(error, 'send');
  });

export const resendInvite = (id: string) =>
  signatures.post<EnvelopeDetail>(`/envelopes/${id}/resend`).catch((error: unknown) => {
    throw actionError(error, 'resend');
  });

export const voidEnvelope = (id: string, reason: string) =>
  signatures.post<EnvelopeDetail>(`/envelopes/${id}/void`, { reason }).catch((error: unknown) => {
    throw actionError(error, 'void');
  });

/** Anula e tira do Orvya, no mesmo pedido. */
export const voidAndDelete = (id: string, reason: string) =>
  signatures.del<{ voided: boolean }>(`/envelopes/${id}`, { reason }).catch((error: unknown) => {
    throw actionError(error, 'void');
  });
