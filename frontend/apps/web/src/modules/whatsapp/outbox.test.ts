import { QueryClient } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import type { Message } from './api';
import { canSendAgain, sendAgain } from './outbox';

const failed = {
  id: 'm1',
  clientId: 'tela-1',
  type: 'text',
  body: 'Rua A, 10',
  media: null,
  revoked: false,
  status: 'FAILED',
  replyTo: null,
} as unknown as Message;

afterEach(() => vi.restoreAllMocks());

it('a recusada sai de novo sempre com o mesmo identificador; a sem confirmação e o modelo, não', async () => {
  for (const status of ['UNCONFIRMED', 'SENDING', 'SENT'] as const)
    expect(canSendAgain({ ...failed, status }, new Set())).toBe(false);
  expect(canSendAgain({ ...failed, type: 'template' }, new Set())).toBe(false);
  expect(canSendAgain(failed, new Set(['tela-1']))).toBe(true);

  const post = vi.spyOn(api, 'post').mockResolvedValue({ ...failed, id: 'm2', status: 'SENT' } as never);
  for (let click = 0; click < 2; click++) await sendAgain(new QueryClient(), 'c1', failed);
  const ids = post.mock.calls.map(([path, body]) => {
    expect(path).toBe('/whatsapp/conversations/c1/forward');
    expect(body).toMatchObject({ messageId: 'm1', again: true });
    return (body as { clientId: string }).clientId;
  });
  expect(ids).toHaveLength(2);
  expect(ids[0]).toBe(ids[1]);
  expect(canSendAgain(failed, new Set([ids[0]!]))).toBe(false);
});
