import { useEffect, useRef, useState, type RefObject } from 'react';
import { CircleIconButton, Icon } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { reducedMotion } from '@/lib/reducedMotion';
import type { BoardColumn } from './api';

type Direction = 'previous' | 'next';

/** As colunas vizinhas, fora da tela ou cortadas; -1 quando não há. */
type Neighbors = Record<Direction, number>;

const DIRECTIONS: Direction[] = ['previous', 'next'];
const NONE: Neighbors = { previous: -1, next: -1 };

/** O começo e o fim de cada coluna no quadro, em px. */
const edges = (board: HTMLElement) =>
  [...board.children].map((child) => {
    const { offsetLeft, offsetWidth } = child as HTMLElement;
    return { start: offsetLeft, end: offsetLeft + offsetWidth };
  });

function read(board: HTMLElement): Neighbors {
  const { scrollLeft, scrollWidth, clientWidth } = board;
  if (scrollWidth - clientWidth <= 1) return NONE;
  const columns = edges(board);
  return {
    previous: columns.filter(({ start }) => start < scrollLeft - 1).length - 1,
    next: columns.findIndex(({ end }) => end > scrollLeft + clientWidth + 1),
  };
}

/**
 * Setas do Kanban (31/12/2026, pedido do dono), uma de cada lado do quadro, a meia altura e sobre a borda dele. Cada uma traz
 * inteira para a tela a coluna que vem daquele lado, com o nome e o total dela na dica, e some quando não há mais nenhuma. O
 * quadro continua rolando pelo toque, pela roda do mouse e pelo teclado; a barra do navegador fica escondida nele.
 */
export function BoardArrows({
  board,
  columns,
}: {
  board: RefObject<HTMLElement | null>;
  columns: BoardColumn[];
}) {
  const [neighbors, setNeighbors] = useState(NONE);
  const buttons = useRef<Record<Direction, HTMLButtonElement | null>>({ previous: null, next: null });
  const order = columns.map(({ stage }) => stage.id).join();

  useEffect(() => {
    const element = board.current;
    if (!element) return;
    const update = () => {
      const found = read(element);
      // A seta que vai sumir passa o foco ao quadro, que também rola pelo teclado.
      for (const direction of DIRECTIONS)
        if (found[direction] < 0 && buttons.current[direction]?.matches(':focus'))
          element.focus({ preventScroll: true });
      setNeighbors((now) => (now.previous === found.previous && now.next === found.next ? now : found));
    };
    update();
    element.addEventListener('scroll', update, { passive: true });
    // As colunas também contam: recolher uma muda o tamanho do quadro sem mudar o da área.
    const observer = new ResizeObserver(update);
    observer.observe(element);
    for (const column of element.children) observer.observe(column);
    return () => {
      element.removeEventListener('scroll', update);
      observer.disconnect();
    };
  }, [board, order]);

  const goTo = (direction: Direction) => {
    const element = board.current;
    const column = element && edges(element)[neighbors[direction]];
    if (!column) return;
    element.scrollTo({
      left: direction === 'previous' ? column.start : column.end - element.clientWidth,
      behavior: reducedMotion() ? 'auto' : 'smooth',
    });
  };

  return DIRECTIONS.map((direction) => {
    const column = columns[neighbors[direction]];
    if (!column) return null;
    const previous = direction === 'previous';
    return (
      // Quem posiciona é a faixa, que não recebe o ponteiro: os cartões embaixo dela continuam clicáveis.
      <div
        key={direction}
        className={cn(
          'pointer-events-none absolute inset-y-0 z-[2] flex items-center',
          previous ? '-left-3.5' : '-right-3.5',
        )}
      >
        <CircleIconButton
          ref={(button) => {
            buttons.current[direction] = button;
          }}
          label={`${previous ? 'Coluna anterior' : 'Próxima coluna'}: ${column.stage.name}, ${column.total.toLocaleString('pt-BR')}`}
          className="pointer-events-auto shadow-md"
          onClick={() => goTo(direction)}
        >
          <Icon name={previous ? 'angle-left' : 'angle-right'} />
        </CircleIconButton>
      </div>
    );
  });
}
