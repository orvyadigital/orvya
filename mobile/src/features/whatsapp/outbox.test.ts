import { onlineManager, QueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { NetworkError } from '@/lib/errors';
import { send } from './outbox';

// O dublê do pacote devolve um identificador vazio, e aqui cada mensagem precisa do seu.
jest.mock('expo-crypto', () => ({
  randomUUID: () => jest.requireActual<typeof import('crypto')>('crypto').randomUUID(),
}));

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const text = (body: string) => ({ kind: 'text' as const, body });
let post: jest.SpyInstance;

beforeEach(() => {
  post = jest.spyOn(api, 'post').mockResolvedValue({ id: 'm1', status: 'SENT' } as never);
});
afterEach(() => {
  onlineManager.setOnline(true);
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

test('num grupo, envia quem foi marcado; sem ninguém, o campo nem vai', async () => {
  const client = new QueryClient();
  const mentions = [{ id: 'all', name: 'todos' }];
  await send(client, 'c3', { ...text('Oi, @todos'), mentions });
  await send(client, 'c3', { ...text('Oi'), mentions: [] });
  expect(post.mock.calls.map(([, body]) => body.mentions)).toEqual([mentions, undefined]);
});
