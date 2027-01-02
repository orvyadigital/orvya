import { onlineManager, QueryClient } from '@tanstack/react-query';
import * as device from '@/features/assistente/readFile';
import { api } from '@/lib/api';
import { NetworkError } from '@/lib/errors';
import * as files from '@/lib/files';
import { pending } from '@/lib/pending';
import { session, type SessionIdentity } from '@/lib/session';
import { forget, forgetDelivered, resend, send, type Outgoing } from './outbox';
import type { Message } from './types';

// O dublê do pacote devolve um identificador vazio, e aqui cada mensagem precisa do seu.
jest.mock('expo-crypto', () => ({
  randomUUID: () => jest.requireActual<typeof import('crypto')>('crypto').randomUUID(),
}));

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const text = (body: string) => ({ kind: 'text' as const, body });
let post: jest.SpyInstance;
const office = (tenant: string): SessionIdentity => ({
  user: { id: 'u1' },
  tenant: { id: tenant },
  sessionKind: 'OFFICE',
  impersonation: null,
});
/** O que está na fila de uma conversa, no escritório de agora. */
const waiting = (conversationId: string) =>
  pending.get<Outgoing>(`${session.context() ?? ''}:${conversationId}`) ?? [];

beforeEach(() => {
  post = jest.spyOn(api, 'post').mockResolvedValue({ id: 'm1', status: 'SENT' } as never);
});
afterEach(() => {
  onlineManager.setOnline(true);
  session.setContext(null);
  pending.clear();
  jest.restoreAllMocks();
});

test('sem internet, a mensagem espera e sai quando ela volta, na ordem', async () => {
  onlineManager.setOnline(false);
  const client = new QueryClient();
  const sent = [send(client, 'c1', text('Primeira')), send(client, 'c1', text('Segunda'))];
  await settle();
  expect(post).not.toHaveBeenCalled();
  onlineManager.setOnline(true);
  expect(await Promise.all(sent)).toEqual([true, true]);
  expect(post.mock.calls.map(([, body]) => body.body)).toEqual(['Primeira', 'Segunda']);
});

test('se a internet cai no meio do envio, tenta de novo com a mesma identificação', async () => {
  post.mockImplementationOnce(async () => {
    onlineManager.setOnline(false);
    throw new NetworkError();
  });
  const sent = send(new QueryClient(), 'c2', text('Oi'));
  await settle();
  onlineManager.setOnline(true);
  expect(await sent).toBe(true);
  const [first, second] = post.mock.calls.map(([, body]) => body.clientId);
  expect(second).toBe(first);
});

test('sem a confirmação do WhatsApp, a mensagem não conta como enviada', async () => {
  post.mockResolvedValueOnce({ id: 'm1', status: 'UNCONFIRMED' } as never);
  expect(await send(new QueryClient(), 'c7', text('Oi'))).toBe(false);
});

test('o arquivo que já saiu do aparelho não é enviado, e o aviso pede para escolher de novo', async () => {
  const upload = jest.spyOn(api, 'upload');
  jest.spyOn(device, 'isOnDevice').mockReturnValue(false);
  const file = { uri: 'file:///foto.jpg', name: 'foto.jpg', mime: 'image/jpeg', size: 1000 };
  expect(await send(new QueryClient(), 'c8', { kind: 'file', body: 'A fachada.', file })).toBe(false);
  expect(upload).not.toHaveBeenCalled();
  expect(waiting('c8')).toMatchObject([
    { state: 'failed', error: 'O arquivo não está mais no aparelho. Escolha de novo.' },
  ]);
});

test('num grupo, envia quem foi marcado; sem ninguém, o campo nem vai', async () => {
  const client = new QueryClient();
  const mentions = [{ id: 'all', name: 'todos' }];
  await send(client, 'c3', { ...text('Oi, @todos'), mentions });
  await send(client, 'c3', { ...text('Oi'), mentions: [] });
  expect(post.mock.calls.map(([, body]) => body.mentions)).toEqual([mentions, undefined]);
});

test('ao trocar de escritório, a que estava na fila não sai pelo outro e fica como não enviada, para tentar de novo', async () => {
  session.setContext(office('t1'));
  onlineManager.setOnline(false);
  const client = new QueryClient();
  const sent = send(client, 'c4', text('Do primeiro escritório'));
  await settle();
  session.setContext(office('t2'));
  onlineManager.setOnline(true);
  expect(await sent).toBe(false);
  expect(post).not.toHaveBeenCalled();
  expect(waiting('c4')).toEqual([]);

  session.setContext(office('t1'));
  const [item] = waiting('c4');
  expect(item).toMatchObject({
    body: 'Do primeiro escritório',
    state: 'failed',
    error: 'Você saiu do escritório antes do envio.',
  });
  resend(client, 'c4', item);
  await settle();
  expect(post.mock.calls.map(([, body]) => body.clientId)).toEqual([item.clientId]);
  expect(waiting('c4')).toEqual([]);
});

test('a que já aparece na conversa sai da fila', async () => {
  post.mockRejectedValueOnce(new NetworkError(true));
  await send(new QueryClient(), 'c5', text('Chegou, mas a resposta se perdeu'));
  const [{ clientId }] = waiting('c5');
  forgetDelivered('c5', [{ clientId: 'outra' } as Message]);
  expect(waiting('c5')).toHaveLength(1);
  forgetDelivered('c5', [{ clientId } as Message]);
  expect(waiting('c5')).toEqual([]);
});

test('apagada a conversa, o que não saiu dela some com o arquivo e não é enviado depois', async () => {
  const removed = jest.spyOn(files, 'removeFile').mockReturnValue(undefined);
  jest.spyOn(device, 'isOnDevice').mockReturnValue(false);
  const client = new QueryClient();
  const file = { uri: 'file:///foto.jpg', name: 'foto.jpg', mime: 'image/jpeg', size: 1000 };
  await send(client, 'c9', { kind: 'file', body: '', file });
  onlineManager.setOnline(false);
  const sent = [send(client, 'c9', text('À espera')), send(client, 'c10', text('De outra conversa'))];
  await settle();
  forget('c9');
  expect(waiting('c9')).toEqual([]);
  expect(removed.mock.calls).toEqual([[file]]);

  onlineManager.setOnline(true);
  expect(await Promise.all(sent)).toEqual([false, true]);
  expect(post.mock.calls.map(([, body]) => body.body)).toEqual(['De outra conversa']);
});

test('o que estava na fila quando o app fechou volta como não enviado', () => {
  jest.isolateModules(() => {
    const { cacheStorage } = jest.requireMock<typeof import('@/lib/storage')>('@/lib/storage');
    cacheStorage.set('envios', {
      ':c6': [{ ...text('Oi'), clientId: 'a1', replyTo: null, createdAt: '', state: 'sending', error: null }],
    });
    jest.requireActual<typeof import('./outbox')>('./outbox');
    const stored = jest.requireActual<typeof import('@/lib/pending')>('@/lib/pending').pending;
    expect(stored.get<Outgoing>(':c6')).toEqual([
      expect.objectContaining({
        body: 'Oi',
        clientId: 'a1',
        state: 'failed',
        error: 'O app fechou antes do envio.',
      }),
    ]);
  });
});
