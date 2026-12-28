import { expect, it } from 'vitest';
import { fittingCount } from './navOverflow';

const rows = (count: number) => Array<number>(count).fill(36);

it('mostra todos os itens quando cabem, sem reservar o "Mais"', () => {
  // 14 itens de 36 px e 13 espaços de 1 px.
  expect(fittingCount(rows(14), 517, 36)).toBe(14);
  expect(fittingCount([], 0, 36)).toBe(0);
});

it('quando falta altura, reserva a linha do "Mais" e corta os do fim', () => {
  expect(fittingCount(rows(14), 516, 36)).toBe(12);
  expect(fittingCount(rows(14), 300, 36)).toBe(7);
  expect(fittingCount(rows(14), 36, 36)).toBe(0);
});

it('o grupo aberto conta a altura dos subitens', () => {
  const open = [36, 36, 36, 106, ...rows(10)];
  expect(fittingCount(open, 517, 36)).toBe(11);
  // O grupo que não cabe vai inteiro para o "Mais", com os seguintes.
  expect(fittingCount(open, 200, 36)).toBe(3);
});
