import { useSyncExternalStore } from 'react';
import type { QueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '@/lib/api';
import { ME_KEY, type Me } from '@/lib/auth';
import { keys, newClientId, putMessage, type Message } from './api';
import { chatPrefs } from './browserPush';
import { scope } from './drafts';
import { canForward, MEDIA_LABEL } from './format';
import type { Mention } from './mentions';
import { playSent } from './sendSound';

export type Content =
  | {
      kind: 'text';
      body: string;
      quickReplyId?: string;
      attachmentName?: string;
      /** Pessoas marcadas, em grupo. */
      mentions?: Mention[];
    }
  | { kind: 'file'; body: string; file: File }
  | { kind: 'document'; body: string; documentId: string; name: string; size: number | null }
  | { kind: 'voice'; file: File; seconds: number }
  | { kind: 'template'; body: string; templateId: string; values: Record<string, string> }
  | {
      kind: 'forward';
      body: string;
      messageId: string;
      label?: string;
      /** A recusada, de novo na mesma conversa: não é encaminhada. */
      again?: boolean;
    };

export type Outgoing = Content & {
  clientId: string;
  replyTo: Message['replyTo'];
  createdAt: string;
  state: 'sending' | 'failed';
  error: string | null;
};

/*
 * Envios em andamento, fora dos componentes: trocar de conversa no meio não perde a mensagem nem o aviso de falha. Cada
 * conversa envia uma por vez, na ordem em que a pessoa escreveu. O `clientId` é o mesmo ao tentar de novo, e o servidor
 * não envia duas vezes o mesmo. A chave leva a sessão: outra pessoa no mesmo navegador não vê o que ficou desta.
 */
const items = new Map<string, Outgoing[]>();
const queues = new Map<string, Promise<unknown>>();
const listeners = new Set<() => void>();
const NONE: Outgoing[] = [];

function change(key: string, update: (list: Outgoing[]) => Outgoing[]) {
  const next = update(items.get(key) ?? NONE);
  if (next.length) items.set(key, next);
  else items.delete(key);
  listeners.forEach((l) => l());
}

function request(conversationId: string, item: Outgoing): Promise<Message> {
  const base = `/whatsapp/conversations/${conversationId}`;
  const { clientId } = item;
  const replyToId = item.replyTo?.id;
  switch (item.kind) {
    case 'text':
      return api.post<Message>(`${base}/messages`, {
        clientId,
        body: item.body,
        replyToId,
        quickReplyId: item.quickReplyId,
        mentions: item.mentions?.length ? item.mentions : undefined,
      });
    case 'document':
      return api.post<Message>(`${base}/document`, {
        clientId,
        documentId: item.documentId,
        body: item.body || undefined,
        replyToId,
      });
    case 'forward':
      return api.post<Message>(`${base}/forward`, {
        clientId,
        messageId: item.messageId,
        again: item.again,
      });
    case 'template':
      return api.post<Message>(`${base}/template`, {
        clientId,
        templateId: item.templateId,
        values: item.values,
      });
    default: {
      const form = new FormData();
      form.append('file', item.file, item.file.name);
      form.append('clientId', clientId);
      if (item.kind === 'file' && item.body) form.append('body', item.body);
      if (replyToId) form.append('replyToId', replyToId);
      return api.upload<Message>(`${base}/${item.kind === 'voice' ? 'voice' : 'files'}`, form);
    }
  }
}

/** Verdadeiro se a mensagem saiu ou entrou na fila do número, que avisa se falhar depois. Sem confirmação, não conta. */
function run(qc: QueryClient, conversationId: string, key: string, item: Outgoing): Promise<boolean> {
  const task = (queues.get(key) ?? Promise.resolve()).then(async () => {
    // Descartada enquanto esperava a vez.
    if (!items.get(key)?.some((x) => x.clientId === item.clientId)) return false;
    let sent = false;
    try {
      const message = await request(conversationId, item);
      sent = message.status !== 'FAILED' && message.status !== 'UNCONFIRMED';
      if (sent && chatPrefs(qc.getQueryData<Me>(ME_KEY)?.preferences?.notificationPrefs).sendSound)
        playSent();
      putMessage(qc, conversationId, message);
      change(key, (list) => list.filter((x) => x.clientId !== item.clientId));
    } catch (e) {
      change(key, (list) =>
        list.map((x) =>
          x.clientId === item.clientId ? { ...x, state: 'failed', error: errorMessage(e) } : x,
        ),
      );
    }
    void qc.invalidateQueries({ queryKey: keys.conversation(conversationId) });
    void qc.invalidateQueries({ queryKey: keys.lists });
    return sent;
  });
  queues.set(key, task);
  void task.finally(() => {
    if (queues.get(key) === task) queues.delete(key);
  });
  return task;
}

export function send(
  qc: QueryClient,
  conversationId: string,
  content: Content,
  replyTo: Message['replyTo'] = null,
  clientId = newClientId(),
): Promise<boolean> {
  const key = scope(conversationId);
  const item: Outgoing = {
    ...content,
    clientId,
    replyTo,
    createdAt: new Date().toISOString(),
    state: 'sending',
    error: null,
  };
  change(key, (list) => [...list, item]);
  return run(qc, conversationId, key, item);
}

/** Uma mensagem que já existe, com o arquivo que está guardado. */
export const copyOf = (m: Message) => ({
  kind: 'forward' as const,
  messageId: m.id,
  body: m.type === 'contacts' ? '' : (m.body ?? ''),
  label: m.type === 'contacts' ? (m.body ?? 'Contato') : MEDIA_LABEL[m.type],
});

/** Vem da recusada: outro clique, outra aba ou outra pessoa da equipe caem no mesmo envio. */
const againId = (m: Message) => `again-${m.id}`;

/**
 * Recusada pelo WhatsApp e ainda não enviada de novo (`sent`: o que está na conversa ou a caminho). A sem confirmação fica de
 * fora, porque o cliente pode tê-la recebido, e o modelo é preenchido outra vez.
 */
export const canSendAgain = (m: Message, sent: ReadonlySet<string | null>) =>
  m.status === 'FAILED' && m.type !== 'template' && canForward(m) && !sent.has(againId(m));

export const sendAgain = (qc: QueryClient, conversationId: string, m: Message) =>
  send(qc, conversationId, { ...copyOf(m), again: true }, m.replyTo, againId(m));

export function resend(qc: QueryClient, conversationId: string, item: Outgoing) {
  const key = scope(conversationId);
  change(key, (list) =>
    list.map((x) => (x.clientId === item.clientId ? { ...x, state: 'sending', error: null } : x)),
  );
  void run(qc, conversationId, key, item);
}

export function dismiss(conversationId: string, clientId: string) {
  change(scope(conversationId), (list) => list.filter((x) => x.clientId !== clientId));
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const useOutbox = (conversationId: string) =>
  useSyncExternalStore(subscribe, () => items.get(scope(conversationId)) ?? NONE);
