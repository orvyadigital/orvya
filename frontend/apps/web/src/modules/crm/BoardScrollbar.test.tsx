import { useRef } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { BoardColumn } from './api';
import { BoardScrollbar } from './BoardScrollbar';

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
      <BoardScrollbar board={board} columns={columns} />
    </>
  );
}

it('os botões dizem a coluna de cada lado, a trazem para a tela e param nas pontas', () => {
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

/** O jsdom não tem PointerEvent: a posição só chega por um evento de mouse com o nome do de ponteiro. */
const point = (element: Element, type: string, clientX: number) =>
  fireEvent(element, new MouseEvent(type, { bubbles: true, cancelable: true, clientX }));

it('o marcador se arrasta, e o clique no trilho o traz', () => {
  const { container } = render(<Board />);
  const board = screen.getByTestId('board');
  const rail = container.querySelector('[data-slot="board-scrollbar"]')!;
  rail.getBoundingClientRect = () => ({ left: 0, width: 200 }) as DOMRect;
  // O marcador vai de 0 a 100 px; cada px do trilho são 4 do quadro.
  point(rail, 'pointerdown', 50);
  expect(board.scrollLeft).toBe(0);
  point(rail, 'pointermove', 75);
  expect(board.scrollLeft).toBe(100);
  point(rail, 'pointerup', 75);
  point(rail, 'pointermove', 20);
  expect(board.scrollLeft).toBe(100);
  fireEvent.scroll(board);
  // Fora dele (25 a 125 px), o clique o centraliza no ponteiro.
  point(rail, 'pointerdown', 150);
  expect(board.scrollLeft).toBe(400);
});

it('não aparece quando todas as colunas cabem', () => {
  render(<Board width={400} />);
  expect(screen.queryByRole('button')).toBeNull();
});
