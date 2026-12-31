import { useRef } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { BoardScrollbar } from './BoardScrollbar';

afterEach(cleanup);

/** Um quadro de 400 px com quatro colunas de 200; `scrollTo` anda na hora. */
function Board({ width = 800 }: { width?: number }) {
  const board = useRef<HTMLDivElement | null>(null);
  const measure = (element: HTMLDivElement | null) => {
    board.current = element;
    if (!element) return;
    Object.defineProperty(element, 'clientWidth', { configurable: true, value: 400 });
    Object.defineProperty(element, 'scrollWidth', { configurable: true, value: width });
    [...element.children].forEach((column, index) =>
      Object.defineProperty(column, 'offsetLeft', { configurable: true, value: index * 200 }),
    );
    element.scrollTo = vi.fn((options: ScrollToOptions) => {
      element.scrollLeft = options.left ?? 0;
      fireEvent.scroll(element);
    }) as unknown as typeof element.scrollTo;
  };
  return (
    <>
      <div ref={measure} data-testid="board">
        {[1, 2, 3, 4].map((column) => (
          <div key={column} />
        ))}
      </div>
      <BoardScrollbar board={board} columns={4} />
    </>
  );
}

it('anda uma coluna por vez e para nas pontas', () => {
  render(<Board />);
  const board = screen.getByTestId('board');
  const next = screen.getByRole('button', { name: 'Próxima coluna' });
  const previous = screen.getByRole('button', { name: 'Coluna anterior' });
  expect(previous.getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(next);
  expect(board.scrollLeft).toBe(200);
  expect(previous.getAttribute('aria-disabled')).toBeNull();
  fireEvent.click(next);
  expect(board.scrollLeft).toBe(400);
  expect(next.getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(previous);
  expect(board.scrollLeft).toBe(200);
});

it('não aparece quando todas as colunas cabem', () => {
  render(<Board width={400} />);
  expect(screen.queryByRole('button')).toBeNull();
});
