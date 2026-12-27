import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { CaptainMark, CaptainWorking } from './icons';
import { OrvyaIA } from './OrvyaIA';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('diz o nome a quem usa leitor de tela, e se cala ao lado do nome escrito', () => {
  const { rerender, container } = render(<OrvyaIA tamanho={28} />);
  expect(screen.getByRole('img', { name: 'Orvya IA' })).toBeTruthy();
  rerender(<OrvyaIA tamanho={28} rotulo="" />);
  expect(screen.queryByRole('img')).toBeNull();
  expect(container.querySelector('.oia')?.getAttribute('aria-hidden')).toBe('true');
});

it('parada não tem estado; pensando e respondeu passam para o desenho', () => {
  vi.useFakeTimers();
  const { rerender, container } = render(<OrvyaIA tamanho={28} />);
  const estado = () => container.querySelector('.oia')?.getAttribute('data-estado');
  expect(estado()).toBeNull();
  rerender(<OrvyaIA tamanho={28} estado="pensando" />);
  act(() => void vi.runAllTimers());
  expect(estado()).toBe('pensando');
  rerender(<OrvyaIA tamanho={28} estado="respondeu" />);
  act(() => void vi.runAllTimers());
  expect(estado()).toBe('respondeu');
});

it('a letra nunca fica menor que 16 px', () => {
  const { container } = render(<CaptainMark size={12} />);
  expect((container.querySelector('.oia') as HTMLElement).style.width).toBe('16px');
});

it('o aviso de espera mostra a marca pensando e o que está sendo feito', () => {
  const { container } = render(<CaptainWorking>Lendo os andamentos…</CaptainWorking>);
  expect(screen.getByText('Lendo os andamentos…')).toBeTruthy();
  expect(container.querySelector('[data-estado="pensando"]')).toBeTruthy();
});
