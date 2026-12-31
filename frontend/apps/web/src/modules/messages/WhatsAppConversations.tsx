import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Badge, Icon } from '@orvya/ui';
import { api } from '@/lib/api';
import { relative } from '@/lib/format';
import { useContactOverview } from '@/modules/contacts/useContactOverview';
import { keys, useWhatsAppEnabled, type Conversation } from '@/modules/whatsapp/api';

/** Conversas do WhatsApp do contato ou vinculadas ao processo. */
export function useRecordConversations({ contactId, matterId }: { contactId?: string; matterId?: string }) {
  const enabled = useWhatsAppEnabled();
  // Uma API anterior ignora o processo e devolveria todas as conversas.
  const byMatter = useContactOverview();
  const target = matterId ? (byMatter ? { matterId } : null) : contactId ? { contactId } : null;
  const list = useQuery({
    queryKey: [...keys.lists, 'record', target],
    queryFn: ({ signal }) =>
      api.get<{ items: Conversation[] }>('/whatsapp/conversations', { box: 'ANY', ...target }, { signal }),
    enabled: enabled && !!target,
  });
  return { items: list.data?.items ?? [], loading: list.isLoading };
}

/** As conversas no alto da aba Mensagens: um clique leva à conversa. Sem conversa, nada aparece. */
export function WhatsAppConversations({ items }: { items: Conversation[] }) {
  if (!items.length) return null;
  return (
    <section aria-label="Conversas do WhatsApp">
      <h3 className="m-0 mb-1 text-sm font-semibold">Conversas do WhatsApp</h3>
      <ul className="m-0 list-none divide-y divide-border rounded-md border border-border p-0">
        {items.map((c) => (
          <li key={c.id}>
            <Link
              to={`/app/crm/conversas/${c.id}`}
              className="flex min-w-0 items-center gap-3 px-3 py-2 text-foreground no-underline hover:bg-action-hover hover:no-underline"
            >
              <Icon name="whatsapp" aria-hidden className="shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{c.name}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {c.lastDirection === 'OUT' ? 'Escritório: ' : ''}
                  {c.lastPreview ?? 'Sem mensagens'}
                </span>
              </span>
              {c.unread > 0 && (
                <Badge tone="success">{c.unread === 1 ? '1 não lida' : `${c.unread} não lidas`}</Badge>
              )}
              {c.lastMessageAt && (
                <span className="shrink-0 text-xs text-muted-foreground">{relative(c.lastMessageAt)}</span>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
