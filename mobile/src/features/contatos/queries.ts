import { useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useCursorList, type CursorPage } from '@/lib/lists';
import { usePerms } from '@/lib/auth';
import { useRefreshAreas } from '@/lib/refresh';
import { NO_FILTERS, queryOf, type ContactFilters } from './filters';
import { findByChannel } from './find';
import type { ContactPeek, TimelineItem, TimelinePage, TimelineType } from './overview';
import type { Contact, ContactListItem, ContactNotification, ContactsPage, ContactSummary } from './types';

async function fetchContacts(
  filters: ContactFilters,
  cursor: string | undefined,
  signal: AbortSignal,
  limit = 30,
) {
  const page = await api.get<ContactsPage>('/contacts', { ...queryOf(filters), limit, cursor }, { signal });
  if (page.items.length || cursor) return page;
  // Nada pelo nome: o texto pode ser um telefone ou um e-mail colado. Os outros filtros continuam valendo.
  const ids = (await findByChannel(filters.q, signal)).map(({ id }) => id);
  if (!ids.length) return page;
  return api.get<ContactsPage>('/contacts', { ...queryOf({ ...filters, q: '' }), ids }, { signal });
}

export function useContacts(filters: ContactFilters, enabled = true) {
  return useCursorList<ContactListItem, ContactsPage>({
    queryKey: ['contacts', 'list', filters],
    fetchPage: (cursor, signal) => fetchContacts(filters, cursor, signal),
    enabled,
  });
}

/**
 * Os contatos em ordem alfabética, para escolher com quem falar. As páginas são maiores: quem não tem celular fica de fora,
 * e a letra tocada no índice pode estar no fim da lista.
 */
export const useContactBook = (q: string, enabled = true) =>
  useCursorList<ContactListItem, ContactsPage>({
    queryKey: ['contacts', 'book', q],
    fetchPage: (cursor, signal) => fetchContacts({ ...NO_FILTERS, q }, cursor, signal, cursor ? 200 : 60),
    enabled,
  });

export const contactKey = (id: string) => ['contacts', 'detail', id];

export function useContact(id: string, enabled = true) {
  return useQuery({
    queryKey: contactKey(id),
    queryFn: ({ signal }) => api.get<Contact>(`/contacts/${id}`, undefined, { signal }),
    enabled,
  });
}

/** Quantidades das seções da ficha. Sem elas, as seções aparecem sem número. */
export function useContactSummary(id: string) {
  return useQuery({
    queryKey: ['contacts', 'summary', id],
    queryFn: ({ signal }) => api.get<ContactSummary>(`/contacts/${id}/summary`, undefined, { signal }),
  });
}

/** O que está em aberto com o contato: na Visão geral dele e nos dados da conversa do WhatsApp. */
export function useContactPeek(id: string | null) {
  const enabled = usePerms().feature('contactOverview');
  return useQuery({
    queryKey: ['contacts', 'peek', id],
    queryFn: ({ signal }) => api.get<ContactPeek>(`/contacts/${id}/peek`, undefined, { signal }),
    enabled: enabled && !!id,
  });
}

export const timelineKey = (id: string) => ['contacts', 'timeline', id];

/** Tudo o que o escritório fez com o contato, do mais recente para o mais antigo. */
export function useContactTimeline(id: string, { q, types }: { q: string; types: TimelineType[] }) {
  return useCursorList<TimelineItem, TimelinePage>({
    queryKey: [...timelineKey(id), { q, types }],
    fetchPage: (cursor, signal) =>
      api.get<TimelinePage>(
        `/contacts/${id}/timeline`,
        { q: q || null, types: types.join(',') || null, cursor },
        { signal },
      ),
  });
}

const notificationsKey = (contactId: string) => ['contacts', 'notifications', contactId];

/** Avisos automáticos do contato. A API manda todos de uma vez. */
export function useContactNotifications(contactId: string) {
  return useCursorList<ContactNotification>({
    queryKey: notificationsKey(contactId),
    fetchPage: async (_cursor, signal) => ({
      items: await api.get<ContactNotification[]>(`/contacts/${contactId}/notifications`, undefined, {
        signal,
      }),
      nextCursor: null,
    }),
  });
}

/** Depois de mudar os avisos: a lista já muda com o que o servidor confirmou, sem esperar outra leitura dela. */
export function useNotificationsChange(contactId: string) {
  const client = useQueryClient();
  const refresh = useRefreshAreas();
  return (change: (items: ContactNotification[]) => ContactNotification[]) => {
    client.setQueryData<InfiniteData<CursorPage<ContactNotification>>>(
      notificationsKey(contactId),
      (data) =>
        data && { ...data, pages: data.pages.map((page) => ({ ...page, items: change(page.items) })) },
    );
    void refresh('contacts');
  };
}
