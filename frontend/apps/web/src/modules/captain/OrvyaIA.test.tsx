import { cleanup, render, screen } from '@testing-library/react';
import { arcosDoOrvyaIA } from '@orvya/ui';
import { afterEach, expect, it } from 'vitest';
import { CaptainMark, CaptainWorking } from './icons';
import { OrvyaIA } from './OrvyaIA';

afterEach(cleanup);

it('diz o nome a quem usa leitor de tela, e se cala ao lado do nome escrito', () => {
  const { rerender, container } = render(<OrvyaIA tamanho={28} />);
  expect(screen.getByRole('img', { name: 'Orvya IA' })).toBeTruthy();
  rerender(<OrvyaIA tamanho={28} rotulo="" />);
  expect(screen.queryByRole('img')).toBeNull();
  expect(container.querySelector('.oia')?.getAttribute('aria-hidden')).toBe('true');
});

it('parado não tem estado; pensando e respondeu passam na hora para o desenho', () => {
  const { rerender, container } = render(<OrvyaIA tamanho={28} />);
  const estado = () => container.querySelector('.oia')?.getAttribute('data-estado');
  expect(estado()).toBeNull();
  rerender(<OrvyaIA tamanho={28} estado="pensando" />);
  expect(estado()).toBe('pensando');
  rerender(<OrvyaIA tamanho={28} estado="respondeu" />);
  expect(estado()).toBe('respondeu');
});

it('são quatro arcos, o primeiro na cor de destaque, com o traço reforçado abaixo de 24 px', () => {
  const { rerender, container } = render(<OrvyaIA tamanho={24} />);
  const arcos = () => [...container.querySelectorAll('.oia-arco')].map((arco) => arco.getAttribute('d'));
  expect(arcos()).toEqual([...arcosDoOrvyaIA('simbolo', 24)]);
  expect(container.querySelectorAll('.oia-a1')).toHaveLength(1);
  expect(container.querySelector('.oia-nome')).toBeNull();
  rerender(<OrvyaIA tamanho={23} />);
  expect(arcos()).toEqual([...arcosDoOrvyaIA('simbolo', 23)]);
  expect(arcos()).not.toEqual([...arcosDoOrvyaIA('simbolo', 24)]);
  rerender(<OrvyaIA forma="horizontal" tamanho={144} />);
  expect(container.querySelector('.oia-nome')).toBeTruthy();
});

it('o símbolo nunca fica menor que 16 px', () => {
  const { container } = render(<CaptainMark size={12} />);
  expect((container.querySelector('.oia') as HTMLElement).style.width).toBe('16px');
});

it('o aviso de espera mostra a marca pensando e o que está sendo feito', () => {
  const { container } = render(<CaptainWorking>Lendo os andamentos…</CaptainWorking>);
  expect(screen.getByText('Lendo os andamentos…')).toBeTruthy();
  expect(container.querySelector('[data-estado="pensando"]')).toBeTruthy();
});
