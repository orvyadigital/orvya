import { expect, it } from 'vitest';
import { parseSnooze, snoozeOptions, snoozeTime } from './snooze';

// Sexta-feira, 1º de janeiro de 2027, 15h.
const now = new Date(2027, 0, 1, 15, 0);
const parse = (text: string) => parseSnooze(text, now);
const date = (...parts: [number, number, number, number?, number?]) =>
  new Date(parts[0], parts[1] - 1, parts[2], parts[3] ?? 9, parts[4] ?? 0);

it('as opções prontas caem sempre no futuro, às 9h nos outros dias', () => {
  expect(snoozeOptions(now).map((o) => o.at)).toEqual([
    date(2027, 1, 1, 18),
    date(2027, 1, 2),
    date(2027, 1, 4),
    date(2027, 1, 8),
    date(2027, 2, 1),
  ]);
  // Na própria segunda, a opção é a da outra semana.
  expect(snoozeOptions(date(2027, 1, 4, 8))[2]!.at).toEqual(date(2027, 1, 11));
});

it('entende o prazo, o dia e a hora escritos', () => {
  expect(parse('2 horas')).toEqual(date(2027, 1, 1, 17));
  expect(parse('daqui a 30 min')).toEqual(date(2027, 1, 1, 15, 30));
  expect(parse('3 dias')).toEqual(date(2027, 1, 4));
  expect(parse('uma semana')).toEqual(date(2027, 1, 8));
  expect(parse('amanhã 14h')).toEqual(date(2027, 1, 2, 14));
  expect(parse('terça-feira às 8:30')).toEqual(date(2027, 1, 5, 8, 30));
  expect(parse('16h')).toEqual(date(2027, 1, 1, 16));
  expect(parse('10h')).toEqual(date(2027, 1, 2, 10));
  expect(parse('15/01 às 10h30')).toEqual(date(2027, 1, 15, 10, 30));
  expect(parse('20/03/2027')).toEqual(date(2027, 3, 20));
});

it('um mês a partir do dia 31 cai no último dia do mês seguinte', () => {
  const lastDay = date(2027, 1, 31, 15);
  expect(snoozeOptions(lastDay)[4]!.at).toEqual(date(2027, 2, 28));
  expect(parseSnooze('1 mês', lastDay)).toEqual(date(2027, 2, 28));
  expect(parseSnooze('2 meses', lastDay)).toEqual(date(2027, 3, 31));
});

it('recusa o que já passou, o que passa de um ano e o que não existe', () => {
  for (const text of ['', 'logo mais', 'hoje', 'hoje 10h', '31/02', '20/03/2030', 'amanhã 25h', '900 dias'])
    expect(parse(text), text).toBeNull();
});

it('diz quando a conversa volta', () => {
  expect(snoozeTime(date(2027, 1, 1, 16), now)).toBe('hoje às 16:00');
  expect(snoozeTime(date(2027, 1, 2), now)).toBe('amanhã às 09:00');
  expect(snoozeTime(date(2027, 1, 4), now)).toContain('às 09:00');
});
