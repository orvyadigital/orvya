import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useCursorList } from '@/lib/lists';
import type { ContactMessage, MessageContext } from './types';

/** Mensagens de um contato ou de um processo. O servidor devolve as 200 mais novas de uma vez, sem páginas. */
export function useMessages(params: { contactId?: string; matterId?: string }) {
  return useCursorList<ContactMessage>({
    queryKey: ['messages', 'list', params],
    fetchPage: async (_cursor, signal) => ({
      items: await api.get<ContactMessage[]>('/messages', params, { signal }),
      nextCursor: null,
    }),
  });
}

export function useMessageContext(contactId: string | null, matterId?: string) {
  return useQuery({
    queryKey: ['messages', 'context', contactId, matterId ?? null],
    queryFn: ({ signal }) =>
      api.get<MessageContext>('/messages/context', { contactId, matterId }, { signal }),
    enabled: !!contactId,
  });
}
