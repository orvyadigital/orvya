import { useEffect, useRef, useState, type PointerEvent, type RefObject } from 'react';
import { Button, Icon } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { reducedMotion } from '@/lib/reducedMotion';
import { TagDot } from '@/modules/tags/TagChips';
import type { BoardColumn } from './api';

/** Onde o quadro está: a parte à vista (0 a 1 da largura inteira) e as colunas vizinhas, fora dela ou cortadas. */
interface Position {
  start: number;
  size: number;
  previous: number;
  next: number;
}

/** O começo e o fim de cada coluna no quadro, em px. */
const edges = (board: HTMLElement) =>
  [...board.children].map((child) => {
    const { offsetLeft, offsetWidth } = child as HTMLElement;
    return { start: offsetLeft, end: offsetLeft + offsetWidth };
  });

function read(board: HTMLElement): Position | null {
  const { scrollLeft, scrollWidth, clientWidth } = board;
  if (scrollWidth - clientWidth <= 1) return null;
  const columns = edges(board);
  return {
    start: scrollLeft / scrollWidth,
    size: clientWidth / scrollWidth,
    previous: columns.filter(({ start }) => start < scrollLeft - 1).length - 1,
    next: columns.findIndex(({ end }) => end > scrollLeft + clientWidth + 1),
  };
}

/**
 * Rolagem do Kanban (31/12/2026, pedido do dono), numa linha embaixo do quadro. Em cada ponta, um botão em pílula do app diz
 * qual coluna vem daquele lado, com a cor, o nome e o total, e a traz inteira para a tela; no meio, um trilho fino, que se
 * arrasta. Só aparece quando as colunas não cabem na tela. O quadro continua rolando pelo toque, pela roda do mouse e pelo
 * teclado; a barra do navegador fica escondida nele.
 */
export function BoardScrollbar({
  board,
  columns,
}: {
  board: RefObject<HTMLElement | null>;
  columns: BoardColumn[];
}) {
  const [position, setPosition] = useState<Position | null>(null);
  const [dragging, setDragging] = useState(false);
  /** Em que ponto do marcador o ponteiro o segura (0 a 1 do trilho). */
  const grip = useRef<number | null>(null);
  const order = columns.map(({ stage }) => stage.id).join();

  useEffect(() => {
    const element = board.current;
    if (!element) return;
    const update = () => setPosition(read(element));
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

  if (!position) return null;
  const { start, size } = position;

  const goTo = (direction: 'previous' | 'next') => {
    const element = board.current;
    const column = element && edges(element)[position[direction]];
    if (!column) return;
    element.scrollTo({
      left: direction === 'previous' ? column.start : column.end - element.clientWidth,
      behavior: reducedMotion() ? 'auto' : 'smooth',
    });
  };

  const pointOf = (event: PointerEvent<HTMLDivElement>) => {
    const rail = event.currentTarget.getBoundingClientRect();
    return rail.width ? (event.clientX - rail.left) / rail.width : 0;
  };
  const drag = (event: PointerEvent<HTMLDivElement>) => {
    if (grip.current === null || !board.current) return;
    board.current.scrollLeft = (pointOf(event) - grip.current) * board.current.scrollWidth;
  };
  const press = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const point = pointOf(event);
    // Fora do marcador, o clique já o traz pelo meio, e dali ele se arrasta.
    grip.current = point >= start && point <= start + size ? point - start : size / 2;
    setDragging(true);
    event.currentTarget.setPointerCapture?.(event.pointerId);
    drag(event);
  };
  const release = () => {
    grip.current = null;
    setDragging(false);
  };

  const neighbor = (direction: 'previous' | 'next') => {
    const column = columns[position[direction]];
    const action = direction === 'previous' ? 'Coluna anterior' : 'Próxima coluna';
    const arrow = (
      <Icon name={direction === 'previous' ? 'angle-left' : 'angle-right'} className="shrink-0 size-4!" />
    );
    return (
      <Button
        variant="outline"
        size="sm"
        aria-label={column ? `${action}: ${column.stage.name}, ${column.total}` : action}
        // Na ponta, o botão continua com o foco do teclado.
        aria-disabled={!column || undefined}
        className={cn(
          'max-w-full min-w-0 gap-1.5',
          direction === 'previous' ? 'justify-self-start' : 'justify-self-end',
          !column && 'cursor-default opacity-40',
        )}
        onClick={() => goTo(direction)}
      >
        {direction === 'previous' && arrow}
        {column && (
          <>
            <TagDot color={column.stage.color} />
            <span className="truncate">{column.stage.name}</span>
            <span className="font-normal text-muted-foreground tabular-nums">
              {column.total.toLocaleString('pt-BR')}
            </span>
          </>
        )}
        {direction === 'next' && arrow}
      </Button>
    );
  };

  return (
    // O trilho fica no centro, com largura fixa: não se mexe quando o nome de um dos lados muda.
    <div className="mt-3 grid shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3">
      {neighbor('previous')}
      {/* Só para o ponteiro: pelo teclado, o quadro rola com as setas ou pelos botões. */}
      <div
        aria-hidden
        data-slot="board-scrollbar"
        className={cn(
          'group/rail flex h-8 w-20 touch-none items-center select-none sm:w-60',
          dragging ? 'cursor-grabbing' : 'cursor-grab',
        )}
        onPointerDown={press}
        onPointerMove={drag}
        onPointerUp={release}
        onPointerCancel={release}
      >
        <div className="relative h-1.5 w-full rounded-full bg-border">
          <div
            className={cn(
              'absolute inset-y-0 rounded-full transition-colors group-hover/rail:bg-foreground',
              dragging ? 'bg-foreground' : 'bg-muted-foreground',
            )}
            style={{ left: `${start * 100}%`, width: `${size * 100}%` }}
          />
        </div>
      </div>
      {neighbor('next')}
    </div>
  );
}
