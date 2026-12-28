import type { Outgoing } from './outbox';
import { firstUnread, timeline } from './timeline';
import type { Message } from './types';

const message = (id: string, patch: Partial<Message> = {}): Message => ({
  id,
  clientId: null,
  direction: 'IN',
  origin: 'CUSTOMER',
  type: 'text',
  body: id,
  payload: null,
  media: null,
  transcript: null,
  transcriptStatus: null,
  replyTo: null,
  reactions: {},
  status: 'RECEIVED',
  error: null,
  sentBy: null,
  sentAt: '2026-12-28T12:00:00-03:00',
  edited: false,
  revoked: false,
  ...patch,
});
const outgoing = (clientId: string): Outgoing => ({
  kind: 'text',
  body: clientId,
  clientId,
  replyTo: null,
  createdAt: '2026-12-28T12:05:00-03:00',
  state: 'sending',
  error: null,
});

it('vai da mais nova para a mais antiga, com os envios na frente', () => {
  const list = timeline([message('a'), message('b')], [outgoing('x')], null);
  expect(list.map(({ key }) => key)).toEqual(['x', 'b', 'a']);
});

it('tira o envio que já voltou do servidor e mantém a chave dele', () => {
  const saved = message('m', { clientId: 'x', direction: 'OUT', origin: 'OFFICE', status: 'SENT' });
  const list = timeline([saved], [outgoing('x')], null);
  expect(list).toHaveLength(1);
  expect(list[0].key).toBe('x');
});

it('mostra o dia só na primeira mensagem dele', () => {
  const list = timeline(
    [message('a', { sentAt: '2026-12-20T09:00:00-03:00' }), message('b'), message('c')],
    [outgoing('x')],
    null,
  );
  expect(list.map(({ day }) => !!day)).toEqual([false, false, true, true]);
});

it('num grupo, outra pessoa começa outra sequência', () => {
  const messages = [
    message('a', { author: 'Ana' }),
    message('b', { author: 'Ana' }),
    message('c', { author: 'Bruno' }),
  ];
  const list = timeline(messages, [], null);
  expect(list.map(({ first }) => first)).toEqual([true, false, true]);
});

it('a sequência termina antes de outra pessoa, de outro dia e do aviso de não lidas', () => {
  const messages = [
    message('a', { sentAt: '2026-12-20T09:00:00-03:00' }),
    message('b'),
    message('c'),
    message('d', { direction: 'OUT', origin: 'OFFICE' }),
    message('e'),
    message('f'),
    message('g'),
  ];
  const list = timeline(messages, [], { id: 'f', count: 2 });
  expect(list.filter(({ last }) => last).map(({ key }) => key)).toEqual(['g', 'e', 'd', 'c', 'a']);
});

it('conta as não lidas só entre as recebidas', () => {
  const messages = [message('a'), message('b'), message('c', { direction: 'OUT' }), message('d')];
  expect(firstUnread(messages, 2)).toEqual({ id: 'b', count: 2 });
  expect(firstUnread(messages, 0)).toBeNull();
  expect(firstUnread([], 3)).toBeNull();
});
