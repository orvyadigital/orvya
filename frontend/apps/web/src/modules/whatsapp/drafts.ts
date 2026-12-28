import { sessionContext } from '@/lib/sessionContext';

/**
 * Rascunho de cada conversa enquanto a aba está aberta: trocar de conversa não perde o que estava escrito. A sessão entra
 * na chave, para outra pessoa no mesmo navegador não receber o texto desta.
 */
const drafts = new Map<string, string>();
const scope = (conversationId: string) => `${sessionContext.identity() ?? ''}:${conversationId}`;

export const getDraft = (conversationId: string) => drafts.get(scope(conversationId)) ?? '';

export function setDraft(conversationId: string, text: string) {
  if (text) drafts.set(scope(conversationId), text);
  else drafts.delete(scope(conversationId));
}
