import { useEffect, useState } from 'react';
import type { TabBarItem } from '@/components/TabBar';
import { useAssistant } from '@/features/assistente/status';
import { useReceivedBadge } from '@/features/publicacoes/queries';
import { useWhatsAppSummary } from '@/features/whatsapp/api';
import { useMe, usePerms } from '@/lib/auth';
import { plural } from '@/lib/format';
import { storage } from '@/lib/storage';

export interface Tab extends Omit<TabBarItem, 'spoken'> {
  /** O que o selo conta, para o VoiceOver. */
  waiting?: string;
}

/**
 * As abas do app. Publicações depende do plano e do perfil da pessoa; o Orvya IA, de o escritório o ter; Conversas, do
 * WhatsApp no plano e de um número conectado.
 */
export function useTabs(): Tab[] {
  const perms = usePerms();
  const publications = perms.feature('publications') && perms.can('publications.access');
  const received = useReceivedBadge(publications);
  const assistant = useAssistantTab();
  const conversations = useConversationsTab();
  const tabs: Tab[] = [
    { name: 'agenda', label: 'Agenda', icon: 'calendar-alt' },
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
  if (assistant) tabs.push({ name: 'assistente', label: 'Orvya IA', icon: 'assistant' });
  if (conversations) tabs.push(conversations);
  return tabs;
}

function useAssistantTab(): boolean {
  const assistant = useAssistant();
  const answered = !assistant.loading && !assistant.error;
  return useLasting('assistente-do-escritorio', answered, assistant.visible('copilot'));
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

/**
 * Se o escritório tem uma aba. Até o servidor responder, vale a última resposta dele, guardada em `key`: a barra não muda de
 * tamanho a cada abertura do app.
 */
function useLasting(key: string, answered: boolean, visible: boolean): boolean {
  const office = useMe().tenant?.id ?? null;
  /** Último escritório que a tinha neste aparelho. */
  const [last] = useState(() => storage.get<string | null>(key));
  useEffect(() => {
    if (answered) storage.set(key, visible ? office : null);
  }, [key, answered, visible, office]);
  return answered ? visible : !!office && last === office;
}
