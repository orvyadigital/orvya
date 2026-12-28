import { barsOf, levelOf } from './useVoice';

it('transforma decibéis em altura, sem sair da faixa', () => {
  expect(levelOf(undefined)).toBe(0.08);
  expect(levelOf(-160)).toBe(0.08);
  expect(levelOf(0)).toBe(1);
});

it('resume a gravação no número pedido de barras, pelo ponto mais alto de cada trecho', () => {
  expect(barsOf([], 3)).toEqual([0.08, 0.08, 0.08]);
  expect(barsOf([0.1, 0.9, 0.2, 0.3, 0.4, 0.1], 3)).toEqual([0.9, 0.3, 0.4]);
  expect(barsOf([0.5], 4)).toEqual([0.5, 0.5, 0.5, 0.5]);
});
