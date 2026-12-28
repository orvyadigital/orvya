import type { QueryClient } from '@tanstack/react-query';
import { refreshConversations } from './api';

const WAIT = 400;

/**
 * Evento `whatsapp.changed`: traz só ids, e a tela busca o conteúdo com as permissões da pessoa. Vários eventos seguidos (a
 * importação do histórico, uma conversa animada) viram uma atualização só.
 */
export function whatsappUpdates(client: QueryClient) {
  const waiting = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    changed(conversationId: unknown) {
      if (typeof conversationId === 'string') waiting.add(conversationId);
      timer ??= setTimeout(() => {
        timer = undefined;
        const ids = [...waiting];
        waiting.clear();
        void refreshConversations(client, ...ids);
      }, WAIT);
    },
    cancel: () => clearTimeout(timer),
  };
}
