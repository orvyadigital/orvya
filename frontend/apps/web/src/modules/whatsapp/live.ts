import type { QueryClient } from '@tanstack/react-query';
import { keys } from './api';

const WAIT_MS = 400;
const pending = new WeakMap<QueryClient, Set<string>>();

/**
 * Evento `whatsapp.changed`: traz só ids, e a tela busca o conteúdo com as permissões da pessoa. Vários eventos seguidos
 * (a importação do histórico, ou mais de uma tela ouvindo) viram uma atualização só.
 */
export function whatsappChanged(qc: QueryClient, data: unknown) {
  const id =
    data && typeof data === 'object' && 'conversationId' in data && typeof data.conversationId === 'string'
      ? data.conversationId
      : null;
  const waiting = pending.get(qc);
  if (waiting) {
    if (id) waiting.add(id);
    return;
  }
  const ids = new Set<string>(id ? [id] : []);
  pending.set(qc, ids);
  setTimeout(() => {
    pending.delete(qc);
    for (const queryKey of [keys.summary, keys.connections, keys.lists, ...[...ids].map(keys.conversation)])
      void qc.invalidateQueries({ queryKey });
  }, WAIT_MS);
}
