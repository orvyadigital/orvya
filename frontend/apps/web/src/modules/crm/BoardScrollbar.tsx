import { useEffect, useRef, useState, type PointerEvent, type RefObject } from 'react';
import { CircleIconButton, Icon } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { reducedMotion } from '@/lib/reducedMotion';
import { TagDot } from '@/modules/tags/TagChips';
import type { BoardColumn } from './api';

/** Um trecho do quadro, em partes da largura inteira dele (0 a 1). */
interface Span {
  start: number;
  size: number;
}
/** O quadro em miniatura: a parte à vista e o lugar de cada coluna. */
interface Miniature {
  view: Span;
  columns: Span[];
}

/** Quanto o ponteiro anda, em px, para o clique virar arraste. */
const DRAG_FROM = 4;
const percent = (part: number) => `${part * 100}%`;
const clamp = (value: number) => Math.min(1, Math.max(0, value));

function read(board: HTMLElement): Miniature | null {
  const whole = board.scrollWidth;
  if (whole - board.clientWidth <= 1) return null;
  return {
    view: { start: board.scrollLeft / whole, size: board.clientWidth / whole },
    columns: [...board.children].map((column) => ({
      start: (column as HTMLElement).offsetLeft / whole,
      size: (column as HTMLElement).offsetWidth / whole,
    })),
  };
}

/** Os nomes das colunas ao longo da barra, cada um no lugar da sua; onde o nome não cabe, só a bolinha do status. */
function Names({ columns, spans, inverse }: { columns: BoardColumn[]; spans: Span[]; inverse?: boolean }) {
  return columns.map(
    ({ stage, total }, index) =>
      spans[index] && (
        <span
          key={stage.id}
          className="@container absolute inset-y-0 flex items-center overflow-hidden px-3 text-xs"
          style={{ left: percent(spans[index].start), width: percent(spans[index].size) }}
        >
          <span className="flex min-w-0 flex-1 items-center justify-center gap-1.5 @min-[4rem]:justify-start">
            <span
              className={cn('inline-flex shrink-0 rounded-full', inverse && 'ring-[1.5px] ring-background')}
            >
              <TagDot color={stage.color} />
            </span>
            <span className="hidden truncate font-semibold @min-[4rem]:inline">{stage.name}</span>
            <span className="hidden tabular-nums @min-[4rem]:inline">{total.toLocaleString('pt-BR')}</span>
          </span>
        </span>
      ),
  );
}

/**
 * Barra de rolagem do Kanban (31/12/2026, pedido do dono): o quadro em miniatura. Cada coluna aparece no lugar dela, com a cor,
 * o nome e o total, e uma lente em cinza-escuro cobre as que estão à vista, com o texto invertido por baixo dela. A lente se
 * arrasta, o clique numa coluna leva até ela, e as setas das pontas andam uma por vez. Fica sempre à vista e só some quando
 * todas as colunas cabem na tela. O quadro continua rolando pelo toque, pela roda do mouse e pelo teclado; a barra do
 * navegador fica escondida nele.
 */
export function BoardScrollbar({
  board,
  columns,
}: {
  board: RefObject<HTMLElement | null>;
  columns: BoardColumn[];
}) {
  const [miniature, setMiniature] = useState<Miniature | null>(null);
  const [dragging, setDragging] = useState(false);
  const track = useRef<HTMLDivElement>(null);
  /** O ponteiro pressionado: onde, em px, e em que ponto da lente ele a segura (0 a 1 do quadro). */
  const hold = useRef<{ x: number; grip: number; onLens: boolean; moved: boolean } | null>(null);
  const order = columns.map(({ stage }) => stage.id).join();

  useEffect(() => {
    const element = board.current;
    if (!element) return;
    const update = () => setMiniature(read(element));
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

  if (!miniature) return null;
  const { view, columns: spans } = miniature;

  const goTo = (left: number) =>
    board.current?.scrollTo({ left, behavior: reducedMotion() ? 'auto' : 'smooth' });
  const step = (direction: 1 | -1) => {
    const element = board.current;
    if (!element) return;
    const starts = [...element.children].map((column) => (column as HTMLElement).offsetLeft);
    const left =
      direction === 1
        ? starts.find((start) => start > element.scrollLeft + 1)
        : starts.filter((start) => start < element.scrollLeft - 1).at(-1);
    goTo(left ?? (direction === 1 ? element.scrollWidth : 0));
  };

  /** O ponto da miniatura embaixo do ponteiro. */
  const pointAt = (clientX: number) => {
    const rail = track.current?.getBoundingClientRect();
    return rail?.width ? clamp((clientX - rail.left) / rail.width) : 0;
  };
  const press = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const point = pointAt(event.clientX);
    const onLens = point >= view.start && point <= view.start + view.size;
    // Fora da lente, o arraste a traz pelo meio.
    hold.current = {
      x: event.clientX,
      grip: onLens ? point - view.start : view.size / 2,
      onLens,
      moved: false,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const drag = (event: PointerEvent<HTMLDivElement>) => {
    const held = hold.current;
    const element = board.current;
    if (!held || !element) return;
    if (!held.moved) {
      if (Math.abs(event.clientX - held.x) < DRAG_FROM) return;
      held.moved = true;
      setDragging(true);
    }
    element.scrollLeft = (pointAt(event.clientX) - held.grip) * element.scrollWidth;
  };
  const release = () => {
    hold.current = null;
    setDragging(false);
  };
  /** Sem arrastar, o clique fora da lente centraliza a coluna embaixo do ponteiro. */
  const drop = (event: PointerEvent<HTMLDivElement>) => {
    const held = hold.current;
    const element = board.current;
    release();
    if (!held || held.moved || held.onLens || !element) return;
    const point = pointAt(event.clientX);
    const target = spans.findIndex(({ start, size }) => point <= start + size);
    const { start, size } = spans[target] ?? { start: point, size: 0 };
    goTo((start + size / 2 - view.size / 2) * element.scrollWidth);
  };

  const arrow = (direction: 1 | -1) => {
    const end = direction === 1 ? view.start + view.size >= 0.999 : view.start <= 0.001;
    return (
      <CircleIconButton
        plain
        size="icon-xs"
        label={direction === 1 ? 'Próxima coluna' : 'Coluna anterior'}
        // Na ponta, o botão continua com o foco do teclado.
        aria-disabled={end || undefined}
        // Setas de 24 px, sem fundo ao passar o mouse (31/12/2026, pedido do dono).
        className={cn(
          'shrink-0 hover:bg-transparent! active:bg-transparent! [&_:is(svg,[data-symbol])]:size-6!',
          end && 'cursor-default opacity-40',
        )}
        onClick={() => !end && step(direction)}
      >
        <Icon name={direction === 1 ? 'angle-right' : 'angle-left'} />
      </CircleIconButton>
    );
  };

  return (
    <div className="mt-3 flex h-10 shrink-0 items-center gap-1 rounded-full bg-muted px-1">
      {arrow(-1)}
      {/* Só para o ponteiro: pelo teclado, o quadro rola com as setas ou por estes botões. */}
      <div
        ref={track}
        aria-hidden
        data-slot="board-scrollbar"
        className={cn(
          'relative h-8 min-w-0 flex-1 touch-none text-muted-foreground select-none',
          dragging ? 'cursor-grabbing' : 'cursor-pointer',
        )}
        onPointerDown={press}
        onPointerMove={drag}
        onPointerUp={drop}
        onPointerCancel={release}
      >
        <Names columns={columns} spans={spans} />
        {/* A lente: os mesmos nomes, invertidos, recortados na parte à vista. O texto muda de cor bem na borda dela. */}
        <div
          className={cn(
            'absolute inset-0 bg-foreground text-background',
            dragging ? 'cursor-grabbing' : 'cursor-grab',
          )}
          style={{
            clipPath: `inset(0 ${percent(clamp(1 - view.start - view.size))} 0 ${percent(clamp(view.start))} round 1rem)`,
          }}
        >
          <Names columns={columns} spans={spans} inverse />
        </div>
      </div>
      {arrow(1)}
    </div>
  );
}
