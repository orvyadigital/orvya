import { expect, it } from 'vitest';
import type { ConversationEvent, Message } from './api';
import { eventText, mergeTimeline, transcriptOf } from './timeline';

const at = (minute: number) => new Date(2027, 0, 1, 10, minute).toISOString();
const message = (id: string, minute: number, extra: Partial<Message> = {}) =>
  ({
    id,
    direction: 'IN',
    origin: 'CUSTOMER',
    type: 'text',
    body: id,
    sentBy: null,
    sentAt: at(minute),
    ...extra,
  }) as Message;
const ana = { id: 'u1', name: 'Ana' };
const event = (id: string, minute: number, extra: Partial<ConversationEvent> = {}): ConversationEvent => ({
  id,
  type: 'NOTE',
  by: ana,
  at: at(minute),
  body: id,
  mentions: [],
  to: null,
  until: null,
  reason: null,
  canDelete: false,
  ...extra,
});

it('a nota entra no lugar dela e divide a sequência do cliente', () => {
  const items = mergeTimeline(
    [message('m1', 1), message('m2', 5)],
    [event('n1', 3), event('fechou', 4, { type: 'CLOSED' })],
    { complete: true, records: false },
  );
  expect(items.map((i) => i.id)).toEqual(['m1', 'n1', 'm2']);
  expect(items.map((i) => i.kind === 'message' && i.first)).toEqual([true, false, true]);
});

it('os registros só aparecem quando a pessoa pede', () => {
  const items = mergeTimeline([message('m1', 1)], [event('fechou', 4, { type: 'CLOSED' })], {
    complete: true,
    records: true,
  });
  expect(items.map((i) => i.id)).toEqual(['m1', 'fechou']);
});

it('com mensagens antigas por carregar, o que é anterior à primeira espera', () => {
  const list = [message('m1', 5)];
  const notes = [event('antiga', 1), event('nova', 9)];
  const ids = (complete: boolean) =>
    mergeTimeline(list, notes, { complete, records: false }).map((i) => i.id);
  expect(ids(false)).toEqual(['m1', 'nova']);
  expect(ids(true)).toEqual(['antiga', 'm1', 'nova']);
});

it('a sequência da mesma pessoa tem nome e avatar na primeira', () => {
  const office = { direction: 'OUT', origin: 'OFFICE', sentBy: 'Ana' } as const;
  const items = mergeTimeline([message('m1', 1), message('m2', 2), message('m3', 3, office)], [], {
    complete: true,
    records: false,
  });
  expect(items.map((i) => i.kind === 'message' && i.first)).toEqual([true, false, true]);
});

it('cada registro vira uma frase', () => {
  const text = (extra: Partial<ConversationEvent>) => eventText(event('e', 1, extra));
  expect(text({ type: 'ASSIGNED', to: ana })).toBe('Ana assumiu a conversa');
  expect(text({ type: 'ASSIGNED', to: { id: 'u2', name: 'Bruno' } })).toBe(
    'Ana passou a conversa para Bruno',
  );
  expect(text({ type: 'WOKE', by: null, reason: 'MESSAGE' })).toBe('A conversa voltou com uma nova mensagem');
  expect(text({ type: 'WOKE', by: null, reason: 'UNSENT' })).toBe(
    'A conversa voltou porque um envio falhou ou ficou sem confirmação',
  );
  expect(text({ type: 'REOPENED', by: null, reason: 'UNSENT' })).toBe(
    'A conversa reabriu porque um envio falhou ou ficou sem confirmação',
  );
  expect(text({ type: 'SNOOZED', until: new Date(2027, 0, 2, 9).toISOString() })).toBe(
    'Ana adiou a conversa para amanhã às 09:00',
  );
});

it('a exportação leva só as mensagens, com quem escreveu', () => {
  const text = transcriptOf(
    'Maria',
    [message('Bom dia', 1), message('Olá', 2, { direction: 'OUT', sentBy: 'Ana' })],
    (m) => m.body ?? '',
  );
  expect(text).toMatch(/Maria: Bom dia\n.*Ana: Olá/);
});

it('o arquivo que não traz a conversa inteira diz isso no começo', () => {
  const text = transcriptOf('Maria', [message('Bom dia', 1)], (m) => m.body ?? '', 'Só as mais recentes.');
  expect(text).toMatch(/^Conversa com Maria no WhatsApp\nSó as mais recentes\.\n\n/);
});
