import { useEffect, useRef } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useMe } from '@/lib/auth';
import { keys } from '@/modules/whatsapp/api';
import { whatsappChanged } from '@/modules/whatsapp/live';

type Listener = (type: string, data: unknown) => void;
type Connection = { listeners: Set<Listener>; close: () => void };

const connections = new Map<string, Connection>();

const REOPEN_MS = 30_000;
const REOPEN_MAX_MS = 5 * 60_000;

/** O que cada evento atualiza, uma vez só, seja qual for o número de telas ouvindo. */
function refreshFrom(qc: QueryClient, type: string, data: unknown) {
  // `ready` é a conexão que (re)abriu: o que mudou no intervalo não chega em evento.
  if (type === 'whatsapp.changed' || type === 'ready') whatsappChanged(qc, data);
  // Ele não diz em qual conversa: a que está aberta também é relida.
  if (type === 'ready') qc.invalidateQueries({ queryKey: keys.conversations });
  if (type.startsWith('alert.') || type === 'ready') {
    qc.invalidateQueries({ queryKey: ['alerts'] });
    // O contador do item ODSign do menu são avisos de envelopes não lidos: muda com cada aviso criado ou lido.
    qc.invalidateQueries({ queryKey: ['odsign', 'counts'] });
  }
  if (type !== 'alert.created') return;
  const { link, matterId } = (data ?? {}) as { link?: unknown; matterId?: unknown };
  if (typeof link === 'string' && link.startsWith('/app/odsign/'))
    qc.invalidateQueries({ queryKey: ['odsign'] });
  if (typeof matterId === 'string') {
    qc.invalidateQueries({ queryKey: ['matters'] });
    qc.invalidateQueries({ queryKey: ['movements'] });
  }
}

/** O navegador reconecta sozinho quando a conexão cai, mas desiste de vez num erro HTTP: aí quem reabre somos nós. */
function openConnection(qc: QueryClient): Connection {
  const listeners = new Set<Listener>();
  let source: EventSource;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let wait = REOPEN_MS;
  const dispatch = (type: string) => (ev: MessageEvent) => {
    wait = REOPEN_MS;
    let data: unknown = null;
    try {
      data = JSON.parse(ev.data)?.payload ?? null;
    } catch {
      /* evento sem JSON */
    }
    refreshFrom(qc, type, data);
    listeners.forEach((l) => l(type, data));
  };
  const open = () => {
    const opened = new EventSource('/api/v1/events/stream', { withCredentials: true });
    source = opened;
    for (const t of ['ready', 'alert.created', 'alert.read', 'alert.updated', 'whatsapp.changed'])
      opened.addEventListener(t, dispatch(t) as EventListener);
    opened.addEventListener('error', () => {
      if (opened.readyState !== 2) return;
      timer = setTimeout(open, wait);
      wait = Math.min(wait * 2, REOPEN_MAX_MS);
    });
  };
  open();
  return {
    listeners,
    close: () => {
      clearTimeout(timer);
      source.close();
    },
  };
}

/** Conexão SSE única (`/api/v1/events/stream`) compartilhada pela aplicação; invalida alertas em tempo real. */
export function useLiveEvents(onEvent?: (type: string, data: any) => void) {
  const qc = useQueryClient();
  const me = useMe();
  const scope = `${me.user.id}:${me.tenant?.id ?? ''}:${me.impersonation?.endsAt ?? ''}`;
  const callback = useRef(onEvent);
  callback.current = onEvent;
  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    const handler: Listener = (type, data) => callback.current?.(type, data);
    let connection = connections.get(scope);
    if (!connection) {
      connection = openConnection(qc);
      connections.set(scope, connection);
    }
    connection.listeners.add(handler);
    return () => {
      connection.listeners.delete(handler);
      if (connection.listeners.size === 0) {
        connection.close();
        connections.delete(scope);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, qc]);
}
