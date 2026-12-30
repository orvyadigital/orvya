import { useSyncExternalStore } from 'react';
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
  watchers.forEach((tell) => tell());
}

const watchers = new Set<() => void>();
const subscribe = (tell: () => void) => {
  watchers.add(tell);
  return () => void watchers.delete(tell);
};

/** O rascunho de uma conversa para a lista, que o mostra no lugar da última mensagem. */
export const useDraft = (conversationId: string) =>
  useSyncExternalStore(subscribe, () => getDraft(conversationId)).trim();

const boxes = new Map<string, (text: string) => void>();

/** A caixa já aberta na pilha recebe o que chegar de outra tela, em vez de só achar o rascunho na próxima abertura. */
export function watchDraft(conversationId: string, onText: (text: string) => void) {
  const key = scope(conversationId);
  boxes.set(key, onText);
  return () => {
    if (boxes.get(key) === onText) boxes.delete(key);
  };
}

/** Deixa um texto pronto na conversa, para a pessoa revisar e enviar. O que ela já escrevia fica antes dele. */
export function fillDraft(conversationId: string, text: string) {
  const current = getDraft(conversationId).trimEnd();
  if (current.includes(text)) return;
  const next = current ? `${current}\n\n${text}` : text;
  setDraft(conversationId, next);
  boxes.get(scope(conversationId))?.(next);
}
