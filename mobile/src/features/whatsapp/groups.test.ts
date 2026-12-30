import {
  hasGroups,
  matchMembers,
  membersLabel,
  mentionables,
  notAddedText,
  previewAuthor,
  type Participant,
} from './groups';
import type { ConnectionLite, Conversation } from './types';

const member = (id: string, name: string, changes: Partial<Participant> = {}): Participant => ({
  id,
  name,
  phone: null,
  saved: true,
  me: false,
  contactId: null,
  role: 'MEMBER',
  number: null,
  ...changes,
});

it('marca todos e cada pessoa, menos o próprio número; nomes iguais levam o telefone', () => {
  const people = [
    member('eu', 'Você', { me: true }),
    member('p1', 'Ana', { number: '5511900000001' }),
    member('p2', 'Ana', { number: '5511900000002' }),
    member('p3', 'Bruno'),
  ];
  expect(mentionables(people)).toEqual([
    { id: 'all', name: 'todos' },
    { id: 'p1', name: 'Ana 5511900000001' },
    { id: 'p2', name: 'Ana 5511900000002' },
    { id: 'p3', name: 'Bruno' },
  ]);
  expect(mentionables([people[0]])).toEqual([]);
});

it('acha o membro pelo nome, sem acento, ou por um pedaço do telefone', () => {
  const people = [member('p1', 'José'), member('p2', 'Bruno', { number: '5511900000002' })];
  const found = (query: string) => matchMembers(people, query).map(({ id }) => id);
  expect(found('jose')).toEqual(['p1']);
  expect(found('90000-0002')).toEqual(['p2']);
  expect(found('00')).toEqual([]);
  expect(found(' ')).toEqual(['p1', 'p2']);
});

it('a prévia diz quem escreveu só no grupo e só quando não foi o escritório', () => {
  const lastMessage = { direction: 'IN', author: 'Ana' } as Conversation['lastMessage'];
  expect(previewAuthor({ isGroup: true, lastMessage })).toBe('Ana');
  expect(previewAuthor({ isGroup: false, lastMessage })).toBeNull();
  expect(previewAuthor({ isGroup: true, lastMessage: { ...lastMessage!, direction: 'OUT' } })).toBeNull();
  // Uma API anterior não diz o autor.
  expect(previewAuthor({ isGroup: true, lastMessage: { ...lastMessage!, author: undefined } })).toBeNull();
  expect(previewAuthor({ isGroup: true, lastMessage: null })).toBeNull();
});

it('conta os membros e explica quem não entrou', () => {
  expect([1, 5].map(membersLabel)).toEqual(['1 membro', '5 membros']);
  expect(
    notAddedText([
      { phone: '(11) 90000-0001', reason: 'só entra pelo link de convite.' },
      { phone: '(11) 90000-0002', reason: 'não tem WhatsApp' },
    ]),
  ).toBe('(11) 90000-0001: só entra pelo link de convite. (11) 90000-0002: não tem WhatsApp.');
});

it('número de uma API anterior não tem grupos', () => {
  expect(hasGroups({ groups: true } as ConnectionLite)).toBe(true);
  expect(hasGroups({} as ConnectionLite)).toBe(false);
  expect(hasGroups(undefined)).toBe(false);
});
