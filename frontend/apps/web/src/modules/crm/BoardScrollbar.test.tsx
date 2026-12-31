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

/** O jsdom não tem PointerEvent: a posição só chega por um evento de mouse com o nome do de ponteiro. */
const point = (element: Element, type: string, clientX: number) =>
  fireEvent(element, new MouseEvent(type, { bubbles: true, cancelable: true, clientX }));

it('arrastar a onda rola o quadro, e o clique leva à coluna', () => {
  const { container } = render(<Board />);
  const board = screen.getByTestId('board');
  const track = container.querySelector('[data-slot="board-scrollbar"]')!;
  track.getBoundingClientRect = () => ({ left: 0, width: 800 }) as DOMRect;
  // Pega a parte à vista (0 a 400) e anda 100 px.
  point(track, 'pointerdown', 100);
  point(track, 'pointermove', 200);
  expect(board.scrollLeft).toBe(100);
  point(track, 'pointerup', 200);
  // A terceira coluna vai para o meio da tela.
  point(track, 'pointerdown', 550);
  point(track, 'pointerup', 550);
  expect(board.scrollLeft).toBe(300);
});

it('sob o ponteiro, aparecem o nome e o total da coluna', () => {
  const { container } = render(<Board />);
  const track = container.querySelector('[data-slot="board-scrollbar"]')!;
  track.getBoundingClientRect = () => ({ left: 0, width: 800 }) as DOMRect;
  expect(screen.queryByText('Concluída')).toBeNull();
  point(track, 'pointermove', 700);
  expect(screen.getByText('Concluída').nextSibling?.textContent).toBe('3');
  // O React ouve a saída do ponteiro pelo `pointerout`.
  point(track, 'pointerout', 700);
  expect(screen.queryByText('Concluída')).toBeNull();
});

it('não aparece quando todas as colunas cabem', () => {
  render(<Board width={400} />);
  expect(screen.queryByRole('button')).toBeNull();
});
