import { useSyncExternalStore } from 'react';
import { session } from '@/lib/session';
import type { QuickReply } from './types';

/**
 * Rascunho de cada conversa enquanto o app está aberto: sair da conversa não perde o que estava escrito. A sessão entra na
 * chave, para outra pessoa no mesmo aparelho não receber o texto desta.
 */
const drafts = new Map<string, string>();
/** A resposta rápida com anexo escolhida na caixa: o arquivo sai do cadastro, com o texto junto. */
const replies = new Map<string, QuickReply>();
const scope = (conversationId: string) => `${session.context() ?? ''}:${conversationId}`;

export const getDraft = (conversationId: string) => drafts.get(scope(conversationId)) ?? '';
export const getDraftReply = (conversationId: string) => replies.get(scope(conversationId)) ?? null;

/** Guarda o que está na caixa e avisa as outras telas da mesma conversa. Sem `reply`, fica a que estava. */
export function setDraft(
  conversationId: string,
  text: string,
  reply: QuickReply | null = getDraftReply(conversationId),
) {
  if (text === getDraft(conversationId) && reply === getDraftReply(conversationId)) return;
  const key = scope(conversationId);
  if (text) drafts.set(key, text);
  else drafts.delete(key);
  if (reply) replies.set(key, reply);
  else replies.delete(key);
  watchers.forEach((tell) => tell());
  boxes.get(key)?.forEach((tell) => tell(text));
}

const watchers = new Set<() => void>();
const subscribe = (tell: () => void) => {
  watchers.add(tell);
  return () => void watchers.delete(tell);
};

/** O rascunho de uma conversa para a lista, que o mostra no lugar da última mensagem. */
export const useDraft = (conversationId: string) =>
  useSyncExternalStore(subscribe, () => getDraft(conversationId)).trim();

const boxes = new Map<string, Set<(text: string) => void>>();

/**
 * A caixa já aberta na pilha acompanha o que muda em outra tela, em vez de só achar o rascunho na próxima abertura. A mesma
 * conversa pode estar aberta mais de uma vez, e o que sai numa caixa não pode continuar na outra.
 */
export function watchDraft(conversationId: string, onText: (text: string) => void) {
  const key = scope(conversationId);
  const open = boxes.get(key) ?? new Set();
  boxes.set(key, open.add(onText));
  return () => void open.delete(onText);
}

/** Deixa um texto pronto na conversa, para a pessoa revisar e enviar. O que ela já escrevia fica antes dele. */
export function fillDraft(conversationId: string, text: string) {
  const current = getDraft(conversationId).trimEnd();
  if (current.includes(text)) return;
  setDraft(conversationId, current ? `${current}\n\n${text}` : text);
}
