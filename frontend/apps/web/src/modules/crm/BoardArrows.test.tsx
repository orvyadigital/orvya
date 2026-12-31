import { useRef } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { BoardColumn } from './api';
import { BoardArrows } from './BoardArrows';

const columns = ['A concluir', 'Em andamento', 'Aguardando', 'Concluída'].map((name, index) => ({
  stage: { id: name, name, color: 'blue', status: 'OPEN', isDefault: false },
  items: [],
  nextCursor: null,
  total: index,
})) as BoardColumn[];

afterEach(cleanup);

/** Um quadro de 400 px com quatro colunas de 200; `scrollTo` anda na hora. */
function Board({ width = 800 }: { width?: number }) {
  const board = useRef<HTMLDivElement | null>(null);
  const measure = (element: HTMLDivElement | null) => {
    board.current = element;
    if (!element) return;
    Object.defineProperty(element, 'clientWidth', { configurable: true, value: 400 });
    Object.defineProperty(element, 'scrollWidth', { configurable: true, value: width });
    [...element.children].forEach((column, index) => {
      Object.defineProperty(column, 'offsetLeft', { configurable: true, value: index * 200 });
      Object.defineProperty(column, 'offsetWidth', { configurable: true, value: 200 });
    });
    element.scrollTo = vi.fn((options: ScrollToOptions) => {
      element.scrollLeft = options.left ?? 0;
      fireEvent.scroll(element);
    }) as unknown as typeof element.scrollTo;
  };
  return (
    <>
      <div ref={measure} data-testid="board">
        {columns.map(({ stage }) => (
          <div key={stage.id} />
        ))}
      </div>
      <BoardArrows board={board} columns={columns} />
    </>
  );
}

it('as setas dizem a coluna de cada lado, a trazem para a tela e continuam à vista nas pontas', () => {
  render(<Board />);
  const board = screen.getByTestId('board');
  const previous = screen.getByRole('button', { name: 'Coluna anterior' });
  expect(previous.getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(screen.getByRole('button', { name: 'Próxima coluna: Aguardando, 2' }));
  expect(board.scrollLeft).toBe(200);
  expect(screen.getByRole('button', { name: 'Coluna anterior: A concluir, 0' })).toBe(previous);
  fireEvent.click(screen.getByRole('button', { name: 'Próxima coluna: Concluída, 3' }));
  expect(board.scrollLeft).toBe(400);
  expect(screen.getByRole('button', { name: 'Próxima coluna' }).getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(screen.getByRole('button', { name: 'Coluna anterior: Em andamento, 1' }));
  expect(board.scrollLeft).toBe(200);
});

it('o quadro só se apaga de cada lado enquanto há mais colunas ali', () => {
  render(<Board />);
  const board = screen.getByTestId('board');
  const fades = () => ['data-more-left', 'data-more-right'].map((name) => board.hasAttribute(name));
  expect(fades()).toEqual([false, true]);
  board.scrollLeft = 200;
  fireEvent.scroll(board);
  expect(fades()).toEqual([true, true]);
  board.scrollLeft = 400;
  fireEvent.scroll(board);
  expect(fades()).toEqual([true, false]);
});

it('a seta fica mais nítida conforme o mouse se aproxima', () => {
  render(<Board />);
  const next = screen.getByRole('button', { name: /^Próxima coluna/ });
  next.getBoundingClientRect = () => ({ left: 400, right: 440, top: 100, bottom: 180 }) as DOMRect;
  // O jsdom não tem PointerEvent: a posição só chega por um evento de mouse com o nome do de ponteiro.
  const at = (clientX: number) => {
    fireEvent(window, new MouseEvent('pointermove', { clientX, clientY: 140 }));
    return Number(next.style.getPropertyValue('--near'));
  };
  expect(at(100)).toBe(0.35);
  const near = at(300);
  expect(near).toBeGreaterThan(0.35);
  expect(at(380)).toBeGreaterThan(near);
  expect(at(420)).toBe(1);
});

it('não aparecem quando todas as colunas cabem', () => {
  render(<Board width={400} />);
  expect(screen.queryByRole('button')).toBeNull();
});
