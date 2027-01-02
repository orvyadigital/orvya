import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { appendFile } from '@/lib/files';
import type { Chat, ChatConfig, Conversation, Mention, MentionType, SendBody } from './types';

export const KEYS = {
  config: ['captain', 'chat', 'config'],
  chats: ['captain', 'chats'],
  chat: (id: string | null) => ['captain', 'chat', id],
} as const;

/** Habilidades e tipos de registro liberados para a pessoa. */
export const useChatConfig = (enabled: boolean) =>
  useQuery({
    queryKey: KEYS.config,
    queryFn: ({ signal }) => api.get<ChatConfig>('/captain/chat/config', undefined, { signal }),
    staleTime: 60_000,
    retry: false,
    enabled,
  });

/** Conversas da pessoa, da mais recente à mais antiga. A pesquisa olha o nome e o texto das mensagens. */
export const useChats = (q: string) =>
  useQuery({
    queryKey: [...KEYS.chats, q],
    queryFn: ({ signal }) => api.get<Chat[]>('/captain/chats', { q }, { signal }),
    staleTime: 15_000,
    placeholderData: keepPreviousData,
  });

/** A API devolve no máximo estas conversas, sem dizer que há mais. */
export const CHATS_LIMIT = 200;

export const searchMentions = (q: string, type: MentionType | null, signal: AbortSignal) =>
  api.get<Mention[]>('/captain/chat/mentions', { q: q.slice(0, 100), type }, { signal });

export const updateChat = (id: string, change: { title?: string; pinned?: boolean }) =>
  api.patch<Chat>(`/captain/chats/${id}`, change);

/** Guarda na proposta a atividade criada a partir dela. `position` é o lugar da proposta na mensagem. */
export const markProposal = (messageId: string, position: number, activityId: string) =>
  api.put(`/captain/chat/messages/${messageId}/proposals/${position}`, { activityId });

/**
 * Com anexos, a pergunta segue como formulário: os campos em JSON, em `payload`, e cada arquivo ao lado, no tamanho dele.
 * Dentro do JSON, os arquivos passariam logo do limite do corpo.
 */
function messageBody(body: unknown): unknown {
  const { attachments, ...fields } = body as Partial<SendBody>;
  if (!attachments?.length) return body;
  const form = new FormData();
  form.append('payload', JSON.stringify(fields));
  for (const file of attachments) appendFile(form, 'files', file);
  return form;
}

/** O que uma conversa aberta pede ao servidor. */
export const conversationServer = {
  /** Resposta em eventos. Não tem limite de tempo: o Orvya IA pode ficar um minuto lendo antes de escrever. */
  stream: (path: string, body: unknown, signal: AbortSignal) =>
    api.response('POST', path, messageBody(body), {
      signal,
      timeout: 0,
      headers: { Accept: 'text/event-stream' },
    }),
  load: (id: string, signal?: AbortSignal) =>
    api.get<Conversation>(`/captain/chats/${id}`, undefined, { signal }),
  list: () => api.get<Chat[]>('/captain/chats'),
  stop: (id: string) => api.post(`/captain/chats/${id}/stop`),
};

export type ConversationServer = typeof conversationServer;
