import { expect, it } from 'vitest';
import { EVERYONE, findMention, mentionsIn, splitMentions } from './mentions';

const ana = { id: '1@lid', name: 'Ana' };
const anaMaria = { id: '2@lid', name: 'Ana Maria' };

it.each([
  ['@', { query: '', start: 0, end: 1 }],
  ['Oi @an', { query: 'an', start: 3, end: 6 }],
  ['Oi @ana ma', { query: 'ana ma', start: 3, end: 10 }],
])('abre a lista de pessoas em %j', (text, expected) =>
  expect(findMention(text, text.length)).toEqual(expected),
);

it.each(['nome@exemplo.com', 'sem arroba', '@um dois tres quatro'])('não abre em %j', (text) =>
  expect(findMention(text, text.length)).toBeNull(),
);

it('o nome mais comprido vale antes do mais curto', () => {
  expect(mentionsIn('Olá, @Ana Maria', [ana, anaMaria])).toEqual([anaMaria]);
  expect(mentionsIn('@Ana e @Ana Maria e @Ana', [ana, anaMaria])).toEqual([ana, anaMaria]);
  expect(mentionsIn('@todos, bom dia', [ana, EVERYONE])).toEqual([EVERYONE]);
});

it('a @ de um e-mail e o nome que só começa igual não marcam ninguém', () => {
  const people = [ana, EVERYONE];
  expect(mentionsIn('Escreva para contato@todosjuntos.com.br ou contato@todos.com.br', people)).toEqual([]);
  expect(mentionsIn('Fale com a @Anabela', people)).toEqual([]);
  expect(splitMentions('nome@todos.com', ['@todos'])).toEqual([{ text: 'nome@todos.com', mention: false }]);
  // Entre sinais de formatação e de pontuação, a marcação continua valendo.
  expect(mentionsIn('*@Ana*, (@todos)', people)).toEqual([ana, EVERYONE]);
});

it('separa os trechos em destaque, com telefone e sinais no nome', () => {
  expect(splitMentions('Oi @(11) 91111-1111!', ['@(11) 91111-1111'])).toEqual([
    { text: 'Oi ', mention: false },
    { text: '@(11) 91111-1111', mention: true },
    { text: '!', mention: false },
  ]);
  expect(splitMentions('Oi', [])).toEqual([{ text: 'Oi', mention: false }]);
});
