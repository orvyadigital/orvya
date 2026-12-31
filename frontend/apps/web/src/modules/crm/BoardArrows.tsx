import { useEffect, useRef, useState, type RefObject } from 'react';
import { Icon, IconButton } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { reducedMotion } from '@/lib/reducedMotion';
import type { BoardColumn } from './api';

type Direction = 'previous' | 'next';

/** As colunas vizinhas, fora da tela ou cortadas; -1 quando não há. */
type Neighbors = Record<Direction, number>;

const DIRECTIONS: Direction[] = ['previous', 'next'];

/** O começo e o fim de cada coluna no quadro, em px. */
const edges = (board: HTMLElement) =>
  [...board.children].map((child) => {
    const { offsetLeft, offsetWidth } = child as HTMLElement;
    return { start: offsetLeft, end: offsetLeft + offsetWidth };
  });

/** Onde começa e termina a área livre do quadro, em px: fora dela fica a margem da página, sobre a qual as colunas se apagam. */
function freeArea(board: HTMLElement) {
  const { paddingLeft, paddingRight } = getComputedStyle(board);
  return { from: parseFloat(paddingLeft) || 0, to: board.clientWidth - (parseFloat(paddingRight) || 0) };
}

/** Nada quando todas as colunas cabem na tela. */
function read(board: HTMLElement): Neighbors | null {
  const { scrollLeft, scrollWidth, clientWidth } = board;
  if (scrollWidth - clientWidth <= 1) return null;
  const columns = edges(board);
  const { from, to } = freeArea(board);
  return {
    previous: columns.filter(({ start }) => start < scrollLeft + from - 1).length - 1,
    next: columns.findIndex(({ end }) => end > scrollLeft + to + 1),
  };
}

/**
 * Setas do Kanban (31/12/2026, pedido do dono), uma de cada lado do quadro, a meia altura, na margem da página: só o ícone,
 * em cinza-escuro. Cada uma traz inteira para a tela a coluna que vem daquele lado, com o nome e o total dela na dica, e só
 * aparece enquanto há uma. O quadro continua rolando pelo toque, pela roda do mouse e pelo teclado; a barra do navegador fica
 * escondida nele.
 */
export function BoardArrows({
  board,
  columns,
}: {
  board: RefObject<HTMLElement | null>;
  columns: BoardColumn[];
}) {
  const [neighbors, setNeighbors] = useState<Neighbors | null>(null);
  const buttons = useRef<Record<Direction, HTMLButtonElement | null>>({ previous: null, next: null });
  const order = columns.map(({ stage }) => stage.id).join();

  useEffect(() => {
    const element = board.current;
    if (!element) return;
    const update = () => {
      const found = read(element);
      // O degradê de cada lado do quadro (CrmPage) só aparece com mais colunas daquele lado.
      element.toggleAttribute('data-more-left', !!found && found.previous >= 0);
      element.toggleAttribute('data-more-right', !!found && found.next >= 0);
      // A seta que vai sumir passa o foco ao quadro, que também rola pelo teclado.
      for (const direction of DIRECTIONS)
        if ((found?.[direction] ?? -1) < 0 && buttons.current[direction]?.matches(':focus'))
          element.focus({ preventScroll: true });
      setNeighbors((now) => (now?.previous === found?.previous && now?.next === found?.next ? now : found));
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

  if (!neighbors) return null;

  const goTo = (direction: Direction) => {
    const element = board.current;
    const column = element && edges(element)[neighbors[direction]];
    if (!column) return;
    const { from, to } = freeArea(element);
    element.scrollTo({
      left: direction === 'previous' ? column.start - from : column.end - to,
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
          previous ? '-left-4 md:-left-7' : '-right-4 md:-right-7',
        )}
      >
        <IconButton
          ref={(button) => {
            buttons.current[direction] = button;
          }}
          label={`${previous ? 'Coluna anterior' : 'Próxima coluna'}: ${column.stage.name}, ${column.total.toLocaleString('pt-BR')}`}
          className="no-fill pointer-events-auto h-20! w-10! border-0 bg-transparent! p-0 text-foreground hover:bg-transparent! active:bg-transparent! [&_:is(svg,[data-symbol])]:size-10!"
          onClick={() => goTo(direction)}
        >
          <Icon name={previous ? 'angle-left' : 'angle-right'} />
        </IconButton>
      </div>
    );
  });
}
