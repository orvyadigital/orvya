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

/** A opacidade da seta com o mouse longe e a distância, em px, em que ela começa a ficar mais nítida. */
const REST = 0.35;
const REACH = 200;

/** A opacidade pela distância do ponteiro à seta: 1 em cima dela, `REST` a partir de `REACH`. */
function nearness(button: HTMLElement, x: number, y: number) {
  const { left, right, top, bottom } = button.getBoundingClientRect();
  const distance = Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - y, 0, y - bottom));
  return 1 - (1 - REST) * Math.min(distance / REACH, 1);
}

/**
 * Setas do Kanban (31/12/2026, pedido do dono), uma de cada lado do quadro, a meia altura, na margem da página: só o ícone,
 * em cinza-escuro e meio transparente, mais nítido conforme o mouse se aproxima e opaco com ele em cima. Cada uma traz
 * inteira para a tela a coluna que vem daquele lado, com o nome e o total dela na dica. As duas ficam sempre à vista enquanto
 * as colunas não cabem na tela; na ponta, a daquele lado não faz nada. O quadro continua rolando pelo toque, pela roda do
 * mouse e pelo teclado; a barra do navegador fica escondida nele.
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
  const shown = !!neighbors;

  useEffect(() => {
    const element = board.current;
    if (!element) return;
    const update = () => {
      const found = read(element);
      // O degradê de cada lado do quadro (CrmPage) só aparece com mais colunas daquele lado.
      element.toggleAttribute('data-more-left', !!found && found.previous >= 0);
      element.toggleAttribute('data-more-right', !!found && found.next >= 0);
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

  // Direto no estilo do botão: o quadro não é desenhado de novo a cada movimento do mouse.
  useEffect(() => {
    if (!shown) return;
    const paint = (opacityOf: (button: HTMLElement) => number) => {
      for (const direction of DIRECTIONS) {
        const button = buttons.current[direction];
        if (button) button.style.setProperty('--near', opacityOf(button).toFixed(2));
      }
    };
    const move = (event: PointerEvent) => {
      if (event.pointerType !== 'touch') paint((button) => nearness(button, event.clientX, event.clientY));
    };
    const leave = () => paint(() => REST);
    const page = document.documentElement;
    window.addEventListener('pointermove', move, { passive: true });
    page.addEventListener('pointerleave', leave);
    return () => {
      window.removeEventListener('pointermove', move);
      page.removeEventListener('pointerleave', leave);
    };
  }, [shown]);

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
    const previous = direction === 'previous';
    const action = previous ? 'Coluna anterior' : 'Próxima coluna';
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
          label={column ? `${action}: ${column.stage.name}, ${column.total.toLocaleString('pt-BR')}` : action}
          // Na ponta, o botão continua no lugar e com o foco do teclado.
          aria-disabled={!column || undefined}
          className={cn(
            'no-fill pointer-events-auto h-20! w-10! border-0 bg-transparent! p-0 text-foreground transition-opacity duration-150 hover:bg-transparent! active:bg-transparent! [&_:is(svg,[data-symbol])]:size-10!',
            column
              ? 'opacity-(--near,0.35)! focus-visible:opacity-100! pointer-coarse:opacity-60!'
              : 'cursor-default opacity-35!',
          )}
          onClick={() => goTo(direction)}
        >
          <Icon name={previous ? 'angle-left' : 'angle-right'} />
        </IconButton>
      </div>
    );
  });
}
