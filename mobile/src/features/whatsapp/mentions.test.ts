import { EVERYONE, findMention, matchMentions, mentionsIn, splitMentions } from './mentions';

const ANA = { id: 'p1', name: 'Ana' };
const ANA_MARIA = { id: 'p2', name: 'Ana Maria' };
const JOSE = { id: 'p3', name: '~José' };

it('acha a @ que está sendo escrita antes do cursor', () => {
  expect(findMention('Oi @an', 6)).toEqual({ query: 'an', start: 3, end: 6 });
  expect(findMention('@', 1)).toEqual({ query: '', start: 0, end: 1 });
  expect(findMention('(@Ana Mar', 9)).toEqual({ query: 'Ana Mar', start: 1, end: 9 });
  // O que vem depois do cursor não conta.
  expect(findMention('Oi @ana tudo', 5)).toEqual({ query: 'a', start: 3, end: 5 });
});

it('um e-mail não marca ninguém, nem o texto que já seguiu adiante', () => {
  expect(findMention('ana@exemplo', 11)).toBeNull();
  expect(findMention('@Ana pode vir amanhã cedo', 25)).toBeNull();
  expect(findMention('Oi', 2)).toBeNull();
});

it('acha a pessoa sem acento e sem o til de quem não está salvo', () => {
  const people = [EVERYONE, ANA, ANA_MARIA, JOSE];
  expect(matchMentions(people, 'jose')).toEqual([JOSE]);
  expect(matchMentions(people, 'ANA')).toEqual([ANA, ANA_MARIA]);
  expect(matchMentions(people, '')).toEqual(people);
});

it('separa os trechos que marcam alguém, com o nome mais comprido antes', () => {
  expect(splitMentions('Oi @Ana Maria e @Ana', ['@Ana', '@Ana Maria'])).toEqual([
    { text: 'Oi ', mention: false },
    { text: '@Ana Maria', mention: true },
    { text: ' e ', mention: false },
    { text: '@Ana', mention: true },
  ]);
  expect(splitMentions('Oi', [])).toEqual([{ text: 'Oi', mention: false }]);
});

it('a @ de um e-mail e o nome que só começa igual não marcam ninguém', () => {
  const people = [EVERYONE, ANA];
  expect(mentionsIn('Escreva para contato@todosjuntos.com.br ou contato@todos.com.br', people)).toEqual([]);
  expect(mentionsIn('Fale com a @Anabela', people)).toEqual([]);
  // Entre sinais de formatação e de pontuação, a marcação continua valendo.
  expect(mentionsIn('*@Ana*, (@todos)', people)).toEqual([ANA, EVERYONE]);
});

it('diz quem o texto marca, uma vez cada', () => {
  const people = [EVERYONE, ANA, ANA_MARIA];
  expect(mentionsIn('@Ana Maria, avise @todos. @Ana Maria?', people)).toEqual([ANA_MARIA, EVERYONE]);
  expect(mentionsIn('Avise a Ana', people)).toEqual([]);
});
