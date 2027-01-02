import { useRef, useState } from 'react';
import { useToast } from '@/components/Toast';
import { useRefreshAreas, type Area } from '@/lib/refresh';

interface ActionTexts<T> {
  loading: string;
  done: string;
  /** O que a resposta acrescenta ao resultado. Com `warning`, algo ficou por fazer. */
  detail?: (response: T) => { text: string; warning: boolean } | undefined;
}

/**
 * Ação de um toque só (excluir, desativar, reenviar): avisa o andamento e o resultado, atualiza as áreas e não repete com
 * dois toques. `run` devolve `true` quando o servidor aceitou.
 */
export function useAction() {
  const toast = useToast();
  const refresh = useRefreshAreas();
  const running = useRef(false);
  /** Um aviso só: o da falha dura mais que uma nova tentativa, e ao lado do resultado dela confundiria. */
  const notice = useRef<number>(undefined);
  const [busy, setBusy] = useState(false);

  const run = async <T>(
    texts: ActionTexts<T>,
    request: () => Promise<T>,
    areas: Area[],
  ): Promise<boolean> => {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    const id = toast.loading(texts.loading, { id: notice.current });
    notice.current = id;
    try {
      const response = await request();
      const detail = texts.detail?.(response);
      (detail?.warning ? toast.warning : toast.success)(texts.done, { id, description: detail?.text });
      void refresh(...areas);
      return true;
    } catch (error) {
      toast.error(error, { id });
      return false;
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  return { busy, run };
}
