import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { Question } from './conversationState';
import type { Mention } from './types';

export const EMPTY: Question = { content: '', mentions: [], skill: null, deep: false, files: [] };

export const MAX_MENTIONS = 6;
/** O que o servidor aceita numa mensagem. */
const MAX_LENGTH = 8000;

export const isBlank = ({ content, mentions, skill, files }: Question) =>
  !content.trim() && !mentions.length && !skill && !files.length;

/** Texto só com o "@" ou o "/", de uma escolha que não foi feita, nunca vira mensagem. */
const LONE_TRIGGER = /^[@/]$/;

/** O texto que não cabe na mensagem fica inteiro na caixa, com este aviso: cortado, perderia o fim sem a pessoa ver. */
export function problemOf({ content }: Question): string | null {
  const { length } = content.trim();
  return length > MAX_LENGTH
    ? `O texto tem ${length.toLocaleString('pt-BR')} caracteres; o limite é ${MAX_LENGTH.toLocaleString('pt-BR')}. Envie em partes ou anexe em PDF.`
    : null;
}

export const canSend = (question: Question) => {
  const text = question.content.trim();
  return (
    !problemOf(question) &&
    (!!question.skill || question.files.length > 0 || (!!text && !LONE_TRIGGER.test(text)))
  );
};

export const addMention = (question: Question, mention: Mention): Question => ({
  ...question,
  mentions: question.mentions.some((other) => other.type === mention.type && other.id === mention.id)
    ? question.mentions
    : [...question.mentions, mention].slice(0, MAX_MENTIONS),
});

/** A pergunta que não foi aceita volta para a caixa, antes do que a pessoa já escreveu depois dela. */
export function putBack(returned: Question, current: Question): Question {
  if (isBlank(current)) return returned;
  return {
    ...returned,
    content: [returned.content, current.content].filter(Boolean).join('\n\n'),
    mentions: current.mentions.reduce(addMention, returned).mentions,
    files: [...returned.files, ...current.files],
  };
}

interface Drafts {
  kept: Map<string, Question>;
  /** As caixas abertas agora, da mais antiga à que está na tela. */
  open: Set<{ key: string; setDraft: Dispatch<SetStateAction<Question>> }>;
}

/**
 * Rascunhos por conversa. Ficam na memória, junto das consultas da sessão: somem ao sair da conta ou trocar de escritório,
 * e nada do que foi escrito vai para o disco.
 */
const drafts = new WeakMap<QueryClient, Drafts>();
const NEW = 'nova';

function draftsOf(client: QueryClient): Drafts {
  const found: Drafts = drafts.get(client) ?? { kept: new Map(), open: new Set() };
  drafts.set(client, found);
  return found;
}

/** A pergunta não foi aceita depois de a pessoa sair: volta para a caixa da conversa, já reaberta ou não. */
export function returnQuestion(client: QueryClient, chatId: string | null, question: Question) {
  const { kept, open } = draftsOf(client);
  const key = chatId ?? NEW;
  const box = [...open].findLast((other) => other.key === key);
  if (box) box.setDraft((current) => putBack(question, current));
  else kept.set(key, putBack(question, kept.get(key) ?? EMPTY));
}

/** O que está na caixa. Volta quando a pessoa reabre a conversa; `initial` abre uma conversa nova já preenchida. */
export function useDraft(chatId: string | null, initial: Question | null) {
  const client = useQueryClient();
  const [{ kept, open }] = useState(() => draftsOf(client));
  const [draft, setDraft] = useState(() => initial ?? kept.get(chatId ?? NEW) ?? EMPTY);
  // A conversa aberta a partir de um registro não deixa rascunho para a próxima conversa nova.
  const key = chatId ?? (initial ? null : NEW);
  const previous = useRef(key);
  useEffect(() => {
    // A conversa nova começou: o que está na caixa agora é dela.
    if (previous.current && previous.current !== key) kept.delete(previous.current);
    previous.current = key;
    if (!key) return;
    if (isBlank(draft)) kept.delete(key);
    else kept.set(key, draft);
  }, [key, draft, kept]);
  useEffect(() => {
    if (!key) return;
    const box = { key, setDraft };
    open.add(box);
    return () => void open.delete(box);
  }, [key, open]);
  return [draft, setDraft] as const;
}
