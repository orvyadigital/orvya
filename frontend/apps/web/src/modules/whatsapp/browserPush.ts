import { useEffect, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useToast } from '@orvya/ui';
import { api, errorMessage } from '@/lib/api';
import { ME_KEY, useMe } from '@/lib/auth';
import { useWhatsAppEnabled } from './api';

/**
 * Notificações das conversas no navegador, com o Orvya aberto ou fechado (`public/push-sw.js`). Ligar vale para este
 * navegador; o que cada notificação mostra vale para a pessoa (`notificationPrefs.whatsappWeb`).
 */

const WORKER = '/push-sw.js';
/** Quem ligou as notificações neste navegador: outra pessoa que entrar nele não passa a recebê-las sem pedir. */
const OWNER = 'orvya.whatsapp.push';

export type PushState = 'loading' | 'unsupported' | 'denied' | 'off' | 'on';

let state: PushState = 'loading';
const listeners = new Set<() => void>();
const change = (next: PushState) => {
  state = next;
  listeners.forEach((l) => l());
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const pushSupported = () =>
  'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

const owner = {
  get: () => {
    try {
      return localStorage.getItem(OWNER);
    } catch {
      return null;
    }
  },
  set: (id: string | null) => {
    try {
      if (id) localStorage.setItem(OWNER, id);
      else localStorage.removeItem(OWNER);
    } catch {
      /* navegador sem armazenamento: vale até fechar */
    }
  },
};

const registration = async () => (pushSupported() ? navigator.serviceWorker.getRegistration('/') : undefined);
const current = async () => (await registration())?.pushManager.getSubscription() ?? null;

function keyBytes(key: string) {
  const text = atob(key.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(text, (c) => c.charCodeAt(0));
}
const sameKey = (a: ArrayBuffer | null | undefined, b: Uint8Array) => {
  const bytes = a && new Uint8Array(a);
  return !!bytes && bytes.length === b.length && bytes.every((v, i) => v === b[i]);
};

/** Inscreve este navegador e o liga à sessão atual. */
async function register() {
  const { publicKey } = await api.get<{ publicKey: string | null }>('/whatsapp/push');
  if (!publicKey) throw new Error('As notificações do navegador ainda não estão disponíveis.');
  const key = keyBytes(publicKey);
  await navigator.serviceWorker.register(WORKER, { scope: '/' });
  const { pushManager } = await navigator.serviceWorker.ready;
  let subscription = await pushManager.getSubscription();
  if (subscription && !sameKey(subscription.options.applicationServerKey, key)) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  const { endpoint, keys } = subscription.toJSON();
  await api.post('/whatsapp/push', { endpoint, keys });
}

export async function enablePush(userId: string) {
  // Primeiro passo, ainda dentro do clique: sem ele o navegador nem mostra a pergunta.
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return change(permission === 'denied' ? 'denied' : 'off');
  await register();
  owner.set(userId);
  change('on');
}

export async function disablePush() {
  const subscription = await current();
  owner.set(null);
  if (subscription) {
    await subscription.unsubscribe();
    await api.post('/whatsapp/push/remove', { endpoint: subscription.endpoint });
  }
  change('off');
}

export async function testPush() {
  const subscription = await current();
  if (!subscription) throw new Error('Ative as notificações neste navegador e tente de novo.');
  await api.post('/whatsapp/push/test', { endpoint: subscription.endpoint });
}

/** Tira da tela do computador as notificações da conversa que a pessoa abriu. */
export async function closeNotifications(conversationId: string) {
  try {
    const shown = await (await registration())?.getNotifications({ tag: `whatsapp-${conversationId}` });
    shown?.forEach((n) => n.close());
  } catch {
    /* a notificação sai da tela sozinha */
  }
}

export const usePushState = () => useSyncExternalStore(subscribe, () => state);

/** Uma vez na moldura do app: mantém este navegador inscrito e abre a conversa da notificação clicada. */
export function useBrowserPush() {
  const me = useMe();
  const enabled = useWhatsAppEnabled();
  const navigate = useNavigate();
  const userId = me.user.id;
  const session = `${userId}:${me.tenant?.id ?? ''}`;
  const impersonating = !!me.impersonation;

  useEffect(() => {
    if (!enabled) return;
    if (!pushSupported()) return change('unsupported');
    if (Notification.permission === 'denied') return change('denied');
    if (impersonating || Notification.permission !== 'granted' || owner.get() !== userId)
      return change('off');
    // A sessão muda a cada entrada, e a inscrição vai com ela.
    let active = true;
    register().then(
      () => active && change('on'),
      () => active && change('off'),
    );
    return () => {
      active = false;
    };
  }, [enabled, impersonating, session, userId]);

  useEffect(() => {
    if (!enabled || !pushSupported()) return;
    const open = (event: MessageEvent) => {
      const { type, link } = (event.data ?? {}) as { type?: string; link?: unknown };
      if (type === 'orvya:open' && typeof link === 'string' && link.startsWith('/app/crm/conversas'))
        navigate(link);
    };
    navigator.serviceWorker.addEventListener('message', open);
    return () => navigator.serviceWorker.removeEventListener('message', open);
  }, [enabled, navigate]);
}

// ------------------------------------------------------------------ preferências

export interface ChatPrefs {
  reactions: boolean;
  sound: boolean;
  preview: boolean;
  sendSound: boolean;
}

/** Os padrões são os do WhatsApp Web. */
export function chatPrefs(all: unknown): ChatPrefs {
  const saved = ((all as { whatsappWeb?: Partial<ChatPrefs> } | null)?.whatsappWeb ??
    {}) as Partial<ChatPrefs>;
  return {
    reactions: saved.reactions === true,
    sound: saved.sound !== false,
    preview: saved.preview !== false,
    sendSound: saved.sendSound === true,
  };
}

export function useChatPrefs() {
  const me = useMe();
  const qc = useQueryClient();
  const toast = useToast();
  const save = useMutation({
    mutationFn: (patch: Partial<ChatPrefs>) =>
      api.put('/me/preferences', { notificationPrefs: { whatsappWeb: patch } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['me', 'preferences'] });
      return qc.invalidateQueries({ queryKey: ME_KEY });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const prefs = chatPrefs(me.preferences?.notificationPrefs);
  return { prefs: save.isPending ? { ...prefs, ...save.variables } : prefs, save: save.mutate };
}
