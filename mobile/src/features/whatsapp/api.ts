import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from '@tanstack/react-query';
import { randomUUID } from 'expo-crypto';
import { useMemo } from 'react';
import { useToast } from '@/components/Toast';
import { api } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { useCursorList } from '@/lib/lists';
import type {
  Box,
  ConnectionLite,
  Conversation,
  ConversationDetail,
  Message,
  MessagesPage,
  MetaTemplate,
  QuickReply,
  Summary,
} from './types';

const KEY = ['whatsapp'] as const;
export const keys = {
  all: KEY,
  summary: [...KEY, 'summary'] as const,
  lists: [...KEY, 'list'] as const,
  conversation: (id: string) => [...KEY, 'conversation', id] as const,
  detail: (id: string) => [...KEY, 'conversation', id, 'detail'] as const,
  messages: (id: string) => [...KEY, 'conversation', id, 'messages'] as const,
  people: (id: string) => [...KEY, 'people', id] as const,
  group: (id: string) => [...KEY, 'conversation', id, 'group'] as const,
  templates: (connectionId: string) => [...KEY, 'templates', connectionId] as const,
  quickReplies: ['messages', 'quick-replies'] as const,
};

/** Números do escritório, contagens e etiquetas em uso. Só com o WhatsApp no plano. */
export function useWhatsAppSummary() {
  const enabled = usePerms().feature('whatsapp');
  return useQuery({
    queryKey: keys.summary,
    queryFn: ({ signal }) => api.get<Summary>('/whatsapp/summary', undefined, { signal }),
    enabled,
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
  });
}

/** Importação das conversas do celular em andamento. */
export const isImporting = (c: Pick<ConnectionLite, 'historySync'>) =>
  c.historySync === 'REQUESTED' || c.historySync === 'RUNNING';

export interface ListFilters {
  box: Box;
  tagId?: string;
  q?: string;
  connectionId?: string;
  contactId?: string;
  /** Uma API anterior não conhece este filtro e devolveria todas: só com a Visão geral do contato ligada. */
  matterId?: string;
}

export const useConversations = (filters: ListFilters, enabled = true) =>
  useCursorList<Conversation>({
    queryKey: [...keys.lists, filters],
    fetchPage: (cursor, signal) => api.get('/whatsapp/conversations', { ...filters, cursor }, { signal }),
    enabled,
  });

export function useConversation(id: string) {
  return useQuery({
    queryKey: keys.detail(id),
    queryFn: ({ signal }) =>
      api.get<ConversationDetail>(`/whatsapp/conversations/${id}`, undefined, { signal }),
  });
}

/** A conversa já vista na lista, para a tela abrir com o nome e a situação na hora, sem esperar a busca. */
export function knownConversation(client: QueryClient, id: string): Conversation | undefined {
  for (const [, data] of client.getQueriesData<InfiniteData<{ items: Conversation[] }>>({
    queryKey: keys.lists,
  }))
    for (const page of data?.pages ?? []) {
      const found = page.items.find((conversation) => conversation.id === id);
      if (found) return found;
    }
  return undefined;
}

type Pages = InfiniteData<MessagesPage, string | undefined>;

/** Da mais nova para trás: cada página traz as anteriores à primeira mensagem da página que já está na tela. */
export function useMessagesOf(id: string) {
  const query = useInfiniteQuery({
    queryKey: keys.messages(id),
    queryFn: ({ pageParam, signal }) =>
      api.get<MessagesPage>(
        `/whatsapp/conversations/${id}/messages`,
        // Os avisos do grupo só vêm para quem sabe mostrá-los.
        { before: pageParam, notices: '1' },
        { signal },
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.hasMore ? last.items[0]?.id : undefined),
  });
  const { data } = query;
  return { query, messages: useMemo(() => flatten(data), [data]) };
}

/** Mensagens na ordem de leitura, sem repetir a que mudou de página entre duas buscas. */
export function flatten(data: InfiniteData<MessagesPage, unknown> | undefined): Message[] {
  const seen = new Set<string>();
  return [...(data?.pages ?? [])]
    .reverse()
    .flatMap((page) => page.items)
    .filter((message) => !seen.has(message.id) && !!seen.add(message.id));
}

/** Põe na tela a mensagem que o envio devolveu, sem esperar a próxima busca. */
export function putMessage(client: QueryClient, conversationId: string, message: Message) {
  client.setQueryData<Pages>(keys.messages(conversationId), (data) => {
    if (!data?.pages.length) return data;
    const known = data.pages.some((page) => page.items.some(({ id }) => id === message.id));
    return {
      ...data,
      pages: data.pages.map((page, index) =>
        known
          ? { ...page, items: page.items.map((other) => (other.id === message.id ? message : other)) }
          : index === 0
            ? { ...page, items: [...page.items, message] }
            : page,
      ),
    };
  });
}

/** Muda uma mensagem que já está na tela. */
export function changeMessage(
  client: QueryClient,
  conversationId: string,
  messageId: string,
  change: (message: Message) => Message,
) {
  client.setQueryData<Pages>(
    keys.messages(conversationId),
    (data) =>
      data && {
        ...data,
        pages: data.pages.map((page) => ({
          ...page,
          items: page.items.map((message) => (message.id === messageId ? change(message) : message)),
        })),
      },
  );
}

/** Muda uma conversa em todas as listas e na tela dela, antes de o servidor responder. */
export function changeConversation(client: QueryClient, id: string, change: Partial<Conversation>) {
  client.setQueriesData<InfiniteData<{ items: Conversation[]; nextCursor: string | null }>>(
    { queryKey: keys.lists },
    (data) =>
      data && {
        ...data,
        pages: data.pages.map((page) => ({
          ...page,
          items: page.items.map((other) => (other.id === id ? { ...other, ...change } : other)),
        })),
      },
  );
  client.setQueryData<ConversationDetail>(keys.detail(id), (data) => data && { ...data, ...change });
}

/** Busca de novo as contagens, as listas e as conversas citadas. */
export function refreshConversations(client: QueryClient, ...ids: string[]) {
  return Promise.all(
    [keys.summary, keys.lists, ...ids.map(keys.conversation)].map((queryKey) =>
      client.invalidateQueries({ queryKey }),
    ),
  );
}

export function useQuickReplies(enabled = true) {
  return useQuery({
    queryKey: keys.quickReplies,
    queryFn: ({ signal }) => api.get<QuickReply[]>('/quick-replies', undefined, { signal }),
    enabled,
    staleTime: 60_000,
  });
}

export function useMetaTemplates(connectionId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: keys.templates(connectionId ?? ''),
    queryFn: ({ signal }) =>
      api.get<{ items: MetaTemplate[]; syncedAt: string | null }>(
        `/whatsapp/connections/${connectionId}/templates`,
        undefined,
        { signal },
      ),
    enabled: enabled && !!connectionId,
    staleTime: 60_000,
  });
}

export function useConversationPeople(id: string, enabled: boolean) {
  return useQuery({
    queryKey: keys.people(id),
    queryFn: ({ signal }) =>
      api.get<{ id: string; name: string }[]>(`/whatsapp/conversations/${id}/people`, undefined, { signal }),
    enabled,
    staleTime: 60_000,
  });
}

/** Responsável, situação, contato, processo e Orvya IA de uma conversa. */
export function useUpdateConversation(id: string) {
  const client = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: (patch: {
      assignedToId?: string | null;
      status?: 'OPEN' | 'CLOSED';
      contactId?: string | null;
      matterId?: string | null;
      ai?: boolean;
    }) => api.patch<ConversationDetail>(`/whatsapp/conversations/${id}`, patch),
    onSuccess: (detail) => {
      client.setQueryData(keys.detail(id), detail);
      void refreshConversations(client);
    },
    onError: (error) => void toast.error(error),
  });
}

/** Identificador do envio, criado no aparelho: repetir com o mesmo valor não manda a mensagem duas vezes. */
export const newClientId = () => randomUUID();
