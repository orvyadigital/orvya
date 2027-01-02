import type { OrvyaDocumentRef } from '@/components/OrvyaDocumentPicker';
import { sessionContext } from '@/lib/sessionContext';
import type { QuickReply } from './api';

/**
 * Rascunho de cada conversa enquanto a aba está aberta: trocar de conversa não perde o que estava escrito. A sessão entra
 * na chave, para outra pessoa no mesmo navegador não receber o texto desta.
 */
const drafts = new Map<string, string>();
export const scope = (conversationId: string) => `${sessionContext.identity() ?? ''}:${conversationId}`;

export const getDraft = (conversationId: string) => drafts.get(scope(conversationId)) ?? '';

export function setDraft(conversationId: string, text: string) {
  if (text) drafts.set(scope(conversationId), text);
  else drafts.delete(scope(conversationId));
}

/** O que estava anexado na caixa: arquivos do computador, documentos do Orvya e a resposta rápida com anexo. */
export interface DraftFiles {
  files: File[];
  documents: OrvyaDocumentRef[];
  withFile: QuickReply | null;
}
const attached = new Map<string, DraftFiles>();

export const getDraftFiles = (conversationId: string) => attached.get(scope(conversationId));

export function setDraftFiles(conversationId: string, draft: DraftFiles | null) {
  if (draft && (draft.files.length || draft.documents.length || draft.withFile))
    attached.set(scope(conversationId), draft);
  else attached.delete(scope(conversationId));
}

const boxes = new Map<string, (text: string) => void>();

/** A caixa aberta na tela recebe o que chegar de fora, em vez de só achar o rascunho na próxima vez que abrir. */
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
