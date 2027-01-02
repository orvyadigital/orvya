import type { Outgoing } from './outbox';
import { dayLabel, firstUnread, floatingDay, nextSound, rowTime, timeline, unreadLabel } from './timeline';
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

it('num grupo, duas pessoas com o mesmo nome não se juntam, e o aviso não é de ninguém', () => {
  const messages = [
    message('a', { author: 'Ana', authorId: 'p1' }),
    message('b', { author: 'Ana', authorId: 'p2' }),
    message('c', { type: 'notice', direction: 'NONE', origin: 'SYSTEM', notice: 'Ana entrou' }),
    message('d', { author: 'Ana', authorId: 'p2' }),
    message('e', { author: 'Ana M.', authorId: 'p2' }),
  ];
  const list = timeline(messages, [], null);
  expect(list.map(({ key, first, last }) => [key, first, last])).toEqual([
    ['e', false, true],
    ['d', true, false],
    ['c', true, true],
    ['b', true, true],
    ['a', true, true],
  ]);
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

it('o aviso diz "não ouvida" quando só chegaram áudios', () => {
  const voice = message('b', { type: 'voice' });
  const unheard = (messages: Message[]) =>
    timeline(messages, [], { id: 'b', count: 1 }).find(({ key }) => key === 'b')?.unheard;
  expect(unheard([message('a'), voice])).toBe(true);
  expect(unheard([message('a'), voice, message('c', { direction: 'OUT' })])).toBe(true);
  expect(unheard([message('a'), voice, message('c')])).toBe(false);
  expect(unreadLabel(1, true)).toBe('Mensagem não ouvida: 1');
  expect(unreadLabel(3)).toBe('Mensagens não lidas: 3');
});

it('depois de um áudio toca o seguinte; depois da gravação que ainda não foi enviada, nenhum', () => {
  const media = { status: 'READY', mime: 'audio/ogg', name: null, size: 1000 } as const;
  const messages = [
    message('a', { type: 'voice', media }),
    message('b', { type: 'voice', media }),
    message('c'),
    message('d', { type: 'voice', media: { ...media, status: 'PENDING' } }),
  ];
  expect(nextSound(messages, 'a')?.id).toBe('b');
  expect(nextSound(messages, 'b')).toBeNull();
  expect(nextSound(messages, 'c')).toBeNull();
  expect(nextSound(messages, 'd')).toBeNull();
  expect(nextSound(messages, 'gravacao')).toBeNull();
});

it('diz o dia como o WhatsApp do iPhone', () => {
  const now = new Date('2026-12-28T12:00:00-03:00');
  const label = (iso: string) => dayLabel(iso, now);
  expect(label('2026-12-28T08:00:00-03:00')).toBe('Hoje');
  expect(label('2026-12-27T12:00:00-03:00')).toBe('Ontem');
  expect(label('2026-12-24T12:00:00-03:00')).toBe('quinta-feira');
  expect(label('2026-12-03T12:00:00-03:00')).toMatch(/^qui\.,? 3 de dez/);
  expect(label('2025-12-03T12:00:00-03:00')).toMatch(/3 de dez\.? de 2025/);
});

it('na lista, os últimos dias aparecem por extenso', () => {
  const now = new Date('2026-12-28T12:00:00-03:00');
  const time = (iso: string) => rowTime(iso, now);
  // A hora é a do aparelho: sem o fuso no texto, o teste vale em qualquer máquina.
  expect(time('2026-12-28T08:05:00')).toBe('08:05');
  expect(time('2026-12-27T12:00:00-03:00')).toBe('Ontem');
  expect(time('2026-12-24T12:00:00-03:00')).toBe('quinta-feira');
  expect(time('2026-12-03T12:00:00-03:00')).toMatch(/^03\/12/);
});

describe('a data que flutua', () => {
  const list = timeline(
    [
      message('a', { sentAt: '2026-12-20T09:00:00-03:00' }),
      message('b', { sentAt: '2026-12-20T09:01:00-03:00' }),
      message('c'),
      message('d'),
    ],
    [],
    null,
  );
  // De baixo para cima: "d" vai de 0 a 100; "c", com o separador do dia dela, até 200; "b", até 300; "a", até 400.
  const at = (edge: number) => floatingDay(list, edge, () => 100);
  const [newer, older] = [list[1].day, list[3].day];

  it('é a do que está no alto', () => {
    expect(at(120)).toEqual({ day: newer, shift: 0 });
    expect(at(300)).toEqual({ day: older, shift: 0 });
  });

  it('é empurrada pelo separador do dia seguinte', () => {
    expect(at(190)).toEqual({ day: older, shift: 0 });
    expect(at(180)).toEqual({ day: older, shift: -10 });
  });

  it('some no começo da conversa, onde o primeiro separador já aparece', () => {
    expect(at(390)).toBeNull();
  });
});
