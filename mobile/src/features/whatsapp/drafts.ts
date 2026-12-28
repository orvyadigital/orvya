import { session } from '@/lib/session';

/**
 * Rascunho de cada conversa enquanto o app está aberto: sair da conversa não perde o que estava escrito. A sessão entra na
 * chave, para outra pessoa no mesmo aparelho não receber o texto desta.
 */
const drafts = new Map<string, string>();
const scope = (conversationId: string) => `${session.context() ?? ''}:${conversationId}`;

export const getDraft = (conversationId: string) => drafts.get(scope(conversationId)) ?? '';

export function setDraft(conversationId: string, text: string) {
  if (text) drafts.set(scope(conversationId), text);
  else drafts.delete(scope(conversationId));
}
