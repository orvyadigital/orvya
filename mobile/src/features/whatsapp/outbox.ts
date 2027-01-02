import { onlineManager, type QueryClient } from '@tanstack/react-query';
import { useCallback, useSyncExternalStore } from 'react';
import { isOnDevice } from '@/features/assistente/readFile';
import { api } from '@/lib/api';
import { ApiError, errorMessage, isStale, NetworkError, StaleSessionError } from '@/lib/errors';
import { appendFile, removeFile, waitingFile, type PickedFile } from '@/lib/files';
import { pending } from '@/lib/pending';
import { session } from '@/lib/session';
import { keys, newClientId, putMessage } from './api';
import type { Mention } from './mentions';
import type { Message } from './types';

export type Content =
  | { kind: 'text'; body: string; quickReplyId?: string; attachmentName?: string; mentions?: Mention[] }
  | { kind: 'file'; body: string; file: PickedFile }
  | { kind: 'document'; body: string; documentId: string; name: string; size: number | null }
  | { kind: 'voice'; file: PickedFile; seconds: number; bars?: number[] | null }
  | { kind: 'template'; body: string; templateId: string; values: Record<string, string> }
  | { kind: 'forward'; body: string; messageId: string; label?: string };

export type Outgoing = Content & {
  clientId: string;
  replyTo: Message['replyTo'];
  createdAt: string;
  state: 'sending' | 'failed';
  error: string | null;
};

/*
 * Envios em andamento, fora dos componentes: sair da conversa no meio não perde a mensagem nem o aviso de falha. Cada
 * conversa envia uma por vez, na ordem em que a pessoa escreveu. O `clientId` é o mesmo ao tentar de novo, e o servidor
 * não envia duas vezes o mesmo. Ficam guardados no aparelho: o que estava na fila quando o app fechou volta como não
 * enviado, para a pessoa decidir, em vez de sair sozinho tempos depois.
 */
const queues = new Map<string, Promise<unknown>>();
const listeners = new Set<() => void>();
const NONE: Outgoing[] = [];

const LEFT = 'Você saiu do escritório antes do envio.';
const CLOSED = 'O app fechou antes do envio.';
const MISSING = {
  file: 'O arquivo não está mais no aparelho. Escolha de novo.',
  voice: 'A gravação não está mais no aparelho. Grave de novo.',
};

pending.revive<Outgoing>((item) => ({
  ...item,
  ...('file' in item && { file: waitingFile(item.file) }),
  state: 'failed',
  error: item.error ?? CLOSED,
}));

/** Conversa na sessão atual: outra pessoa no mesmo aparelho não vê o que ficou desta. */
const scope = (conversationId: string) => `${session.context() ?? ''}:${conversationId}`;

function change(key: string, update: (list: Outgoing[]) => Outgoing[]) {
  pending.set(key, update(pending.get<Outgoing>(key) ?? NONE));
  listeners.forEach((listener) => listener());
}

/** Nestes, o servidor ainda leva o arquivo até a Meta antes de responder. */
const WITH_FILE = { timeout: 180_000 };

function request(conversationId: string, item: Outgoing): Promise<Message> {
  const base = `/whatsapp/conversations/${conversationId}`;
  const { clientId } = item;
  const replyToId = item.replyTo?.id;
  switch (item.kind) {
    case 'text':
      return api.post<Message>(
        `${base}/messages`,
        {
          clientId,
          body: item.body,
          replyToId,
          quickReplyId: item.quickReplyId,
          mentions: item.mentions?.length ? item.mentions : undefined,
        },
        item.quickReplyId ? WITH_FILE : undefined,
      );
    case 'document':
      return api.post<Message>(
        `${base}/document`,
        { clientId, documentId: item.documentId, body: item.body || undefined, replyToId },
        WITH_FILE,
      );
    case 'forward':
      return api.post<Message>(`${base}/forward`, { clientId, messageId: item.messageId }, WITH_FILE);
    case 'template':
      return api.post<Message>(`${base}/template`, {
        clientId,
        templateId: item.templateId,
        values: item.values,
      });
    default: {
      // O sistema limpa o cache quando falta espaço, e a leitura que falha no meio do envio pareceria falta de internet.
      if (!isOnDevice(item.file.uri)) throw new ApiError(0, 'FILE_MISSING', MISSING[item.kind]);
      const form = new FormData();
      appendFile(form, 'file', item.file);
      form.append('clientId', clientId);
      if (item.kind === 'file' && item.body) form.append('body', item.body);
      if (replyToId) form.append('replyToId', replyToId);
      return api.upload<Message>(
        `${base}/${item.kind === 'voice' ? 'voice' : 'files'}`,
        form,
        item.file.size,
      );
    }
  }
}

/** Termina quando a internet volta; com ela, na hora. */
const online = () =>
  new Promise<void>((resolve) => {
    if (onlineManager.isOnline()) return resolve();
    const stop = onlineManager.subscribe((back) => {
      if (!back) return;
      stop();
      resolve();
    });
  });

/** Verdadeiro se a mensagem saiu ou entrou na fila do número, que avisa se falhar depois. Sem confirmação, não conta. */
function run(client: QueryClient, conversationId: string, key: string, item: Outgoing): Promise<boolean> {
  const generation = session.generation();
  const task = (queues.get(key) ?? Promise.resolve()).then(async () => {
    /** Descartada enquanto esperava a vez, ou já entregue. */
    const gone = () => !pending.get<Outgoing>(key)?.some(({ clientId }) => clientId === item.clientId);
    /** Sem internet, a mensagem fica com o relógio e sai quando ela voltar, como no WhatsApp. */
    const deliver = async (): Promise<Message | null> => {
      for (;;) {
        await online();
        if (gone()) return null;
        // Trocou de escritório ou saiu da conta: a mensagem não pode sair pela conta de outro.
        if (generation !== session.generation()) throw new StaleSessionError();
        try {
          return await request(conversationId, item);
        } catch (error) {
          // Caiu no meio: o mesmo `clientId` não duplica o que já tinha chegado.
          if (!(error instanceof NetworkError) || onlineManager.isOnline()) throw error;
        }
      }
    };
    let sent = false;
    try {
      const message = await deliver();
      if (!message) return false;
      sent = message.status !== 'FAILED' && message.status !== 'UNCONFIRMED';
      putMessage(client, conversationId, message);
      change(key, (list) => list.filter(({ clientId }) => clientId !== item.clientId));
    } catch (error) {
      change(key, (list) =>
        list.map((other) =>
          other.clientId === item.clientId
            ? { ...other, state: 'failed', error: isStale(error) ? LEFT : errorMessage(error) }
            : other,
        ),
      );
    }
    void client.invalidateQueries({ queryKey: keys.conversation(conversationId) });
    void client.invalidateQueries({ queryKey: keys.lists });
    return sent;
  });
  queues.set(key, task);
  void task.finally(() => {
    if (queues.get(key) === task) queues.delete(key);
  });
  return task;
}

export function send(
  client: QueryClient,
  conversationId: string,
  content: Content,
  replyTo: Message['replyTo'] = null,
): Promise<boolean> {
  const key = scope(conversationId);
  const item: Outgoing = {
    ...content,
    clientId: newClientId(),
    replyTo,
    createdAt: new Date().toISOString(),
    state: 'sending',
    error: null,
  };
  change(key, (list) => [...list, item]);
  return run(client, conversationId, key, item);
}

export function resend(client: QueryClient, conversationId: string, item: Outgoing) {
  const key = scope(conversationId);
  change(key, (list) =>
    list.map((other) =>
      other.clientId === item.clientId ? { ...other, state: 'sending', error: null } : other,
    ),
  );
  void run(client, conversationId, key, item);
}

export function dismiss(conversationId: string, clientId: string) {
  change(scope(conversationId), (list) => list.filter((other) => other.clientId !== clientId));
}

/** Conversa apagada: o que não saiu vai junto, com os arquivos, porque não há mais tela de onde descartá-lo. */
export function forget(conversationId: string) {
  const key = scope(conversationId);
  const left = pending.get<Outgoing>(key) ?? NONE;
  change(key, () => NONE);
  for (const item of left) if ('file' in item) removeFile(item.file);
}

/** Tira da fila a que o servidor já devolveu na conversa: o envio chegou, e só a resposta dele se perdeu. */
export function forgetDelivered(conversationId: string, messages: Message[]) {
  const key = scope(conversationId);
  const list = pending.get<Outgoing>(key);
  if (!list) return;
  const delivered = new Set(messages.map(({ clientId }) => clientId));
  if (list.some(({ clientId }) => delivered.has(clientId)))
    change(key, (all) => all.filter(({ clientId }) => !delivered.has(clientId)));
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const useOutbox = (conversationId: string) =>
  useSyncExternalStore(
    subscribe,
    useCallback(() => pending.get<Outgoing>(scope(conversationId)) ?? NONE, [conversationId]),
  );
