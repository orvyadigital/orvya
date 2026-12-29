import type { TabBarItem } from '@/components/TabBar';
import { useReceivedBadge } from '@/features/publicacoes/queries';
import { useWhatsAppSummary } from '@/features/whatsapp/api';
import { usePerms } from '@/lib/auth';
import { plural } from '@/lib/format';
import { useLasting } from '@/lib/lasting';

export interface Tab extends Omit<TabBarItem, 'spoken'> {
  /** O que o selo conta, para o VoiceOver. */
  waiting?: string;
}

/**
 * As abas do app, na ordem da barra. Publicações depende do plano e do perfil da pessoa; Conversas, do WhatsApp no plano e de
 * um número conectado. O Orvya IA não é aba: fica no botão que flutua acima dela.
 */
export function useTabs(): Tab[] {
  const perms = usePerms();
  const publications = perms.feature('publications') && perms.can('publications.access');
  const received = useReceivedBadge(publications);
  const conversations = useConversationsTab();
  const tabs: Tab[] = [
    { name: 'agenda', label: 'Agenda', icon: 'calendar-alt' },
    { name: 'contatos', label: 'Contatos', icon: 'user' },
    { name: 'processos', label: 'Processos', icon: 'folder' },
  ];
  if (publications)
    tabs.push({
      name: 'publicacoes',
      label: 'Publicações',
      icon: 'bullhorn',
      badge: received,
      waiting: received && `${received} a tratar`,
    });
  if (conversations) tabs.push(conversations);
  return tabs;
}

function useConversationsTab(): Tab | null {
  const perms = usePerms();
  const summary = useWhatsAppSummary().data;
  const included = perms.feature('whatsapp');
  const unread = summary?.unread ?? 0;
  const visible = useLasting(
    'conversas-do-escritorio',
    !included || !!summary,
    // Sem número conectado, só interessa a quem pode conectar um.
    included && !!summary && (summary.connections.length > 0 || perms.can('admin.access')),
  );
  if (!visible) return null;
  return {
    name: 'conversas',
    label: 'Conversas',
    icon: 'chats',
    white: true,
    badge: unread > 99 ? '99+' : unread ? String(unread) : undefined,
    waiting: unread ? plural(unread, 'conversa não lida', 'conversas não lidas') : undefined,
  };
}
