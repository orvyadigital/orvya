import { describe, expect, it } from 'vitest';
import type { QuickReply } from './api';
import { findSlash, matchReplies } from './quickTrigger';
import { cleanShortcut } from './shortcut';

const reply = (shortcut: string | null, name: string, body: string): QuickReply => ({
  id: name,
  shortcut,
  name,
  body,
  attachment: null,
  canEdit: true,
  updatedAt: '2026-12-28T12:00:00Z',
});

describe('findSlash', () => {
  it.each([
    ['/', { query: '', start: 0, end: 1 }],
    ['/bom', { query: 'bom', start: 0, end: 4 }],
    ['Olá /end', { query: 'end', start: 4, end: 8 }],
    ['Olá\n/end', { query: 'end', start: 4, end: 8 }],
  ])('abre no começo ou depois de um espaço: %j', (text, expected) => {
    expect(findSlash(text, text.length)).toEqual(expected);
  });

  it.each(['12/03', 'https://exemplo.com.br/a', 'e/ou', '/bom dia', '//'])(
    'não abre em data, endereço nem depois do espaço: %j',
    (text) => expect(findSlash(text, text.length)).toBeNull(),
  );

  it('usa o texto antes do cursor', () => {
    expect(findSlash('/bom tarde', 4)).toEqual({ query: 'bom', start: 0, end: 4 });
  });
});

it('procura sem acento, com o atalho antes do nome e do texto', () => {
  const list = [
    reply('horario', 'Horário', 'Das 9h às 18h, na sede'),
    reply('mapa', 'Localização', 'Nossa sede fica na Rua A'),
    reply('sede', 'Endereço', 'Rua A, 10'),
    reply(null, 'Sede nova', 'Mudamos'),
  ];
  expect(matchReplies(list, 'SÉDE').map((r) => r.name)).toEqual([
    'Endereço',
    'Sede nova',
    'Horário',
    'Localização',
  ]);
  expect(matchReplies(list, 'nada')).toEqual([]);
  expect(matchReplies(list, '')).toEqual(list);
});

it('limpa o atalho digitado', () => {
  expect(cleanShortcut('/bom dia!')).toBe('bom-dia');
  expect(cleanShortcut('endereço_1')).toBe('endereço_1');
  expect(cleanShortcut('a'.repeat(40))).toHaveLength(25);
});
