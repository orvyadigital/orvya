import { useEffect, useRef, useState, type PointerEvent, type RefObject } from 'react';
import { CircleIconButton, Icon } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { reducedMotion } from '@/lib/reducedMotion';
import { TagDot } from '@/modules/tags/TagChips';
import { tagDotClass } from '@/modules/tags/api';
import type { BoardColumn } from './api';

/** Um trecho do quadro, em partes da largura inteira dele (0 a 1). */
interface Span {
  start: number;
  size: number;
}
/** O que a onda desenha: a parte do quadro à vista, o lugar de cada coluna e quantos traços cabem. */
interface Wave {
  view: Span;
  columns: Span[];
  ticks: number;
}

/** Um traço a cada 10 px, de 4 px (um ponto, fora da tela) a 28 px de altura. */
const TICK_EVERY = 10;
const TICK_MIN = 4;
const TICK_MAX = 28;
/** Quanto o ponteiro anda, em px, para o clique virar arraste. */
const DRAG_FROM = 4;
const clamp = (value: number) => Math.min(1, Math.max(0, value));

function read(board: HTMLElement): Wave | null {
  const whole = board.scrollWidth;
  if (whole - board.clientWidth <= 1) return null;
  return {
    view: { start: board.scrollLeft / whole, size: board.clientWidth / whole },
    columns: [...board.children].map((column) => ({
      start: (column as HTMLElement).offsetLeft / whole,
      size: (column as HTMLElement).offsetWidth / whole,
    })),
    ticks: Math.max(24, Math.round(board.clientWidth / TICK_EVERY)),
  };
}

/** A coluna em um ponto do quadro; no vão entre duas, a da esquerda. */
const columnAt = (spans: Span[], point: number) =>
  Math.max(
    0,
    spans.findIndex(({ start }, index) => point >= start && point < (spans[index + 1]?.start ?? Infinity)),
  );

/** A altura de um traço, em px: um arco sobre a parte à vista e uma crista que acompanha o ponteiro. */
function tickHeight(point: number, view: Span, fromPointer: number | null) {
  const inside = (point - view.start) / view.size;
  const arc = inside >= 0 && inside <= 1 ? 0.25 + 0.4 * Math.sin(Math.PI * inside) : 0;
  const crest = fromPointer === null ? 0 : Math.exp(-((fromPointer / 3.5) ** 2));
  return Math.round(TICK_MIN + (TICK_MAX - TICK_MIN) * (1 - (1 - arc) * (1 - crest)));
}

/**
 * Barra de rolagem do Kanban (31/12/2026, pedido do dono): uma onda de traços na cor do status de cada coluna, sem caixa nem
 * fundo. Os traços do que está à vista sobem em arco; os demais viram pontos claros. A onda cresce sob o ponteiro, com o nome
 * e o total daquela coluna logo acima. Arrastar rola o quadro, o clique leva à coluna, e as setas das pontas andam uma por
 * vez. Fica sempre à vista e só some quando todas as colunas cabem na tela. O quadro continua rolando pelo toque, pela roda
 * do mouse e pelo teclado; a barra do navegador fica escondida nele.
 */
export function BoardScrollbar({
  board,
  columns,
}: {
  board: RefObject<HTMLElement | null>;
  columns: BoardColumn[];
}) {
  const [wave, setWave] = useState<Wave | null>(null);
  /** O ponteiro sobre a onda, de 0 a 1. */
  const [pointer, setPointer] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const track = useRef<HTMLDivElement>(null);
  /** O ponteiro pressionado: onde, em px, e em que ponto da parte à vista ele segura o quadro (0 a 1). */
  const hold = useRef<{ x: number; grip: number; moved: boolean } | null>(null);
  const order = columns.map(({ stage }) => stage.id).join();

  useEffect(() => {
    const element = board.current;
    if (!element) return;
    const update = () => setWave(read(element));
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

  if (!wave) return null;
  const { view, columns: spans, ticks } = wave;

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

  /** O ponto da onda embaixo do ponteiro. */
  const pointAt = (clientX: number) => {
    const rail = track.current?.getBoundingClientRect();
    return rail?.width ? clamp((clientX - rail.left) / rail.width) : 0;
  };
  const press = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const point = pointAt(event.clientX);
    const inView = point >= view.start && point <= view.start + view.size;
    // Fora da parte à vista, o arraste a traz pelo meio.
    hold.current = { x: event.clientX, grip: inView ? point - view.start : view.size / 2, moved: false };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const drag = (event: PointerEvent<HTMLDivElement>) => {
    const point = pointAt(event.clientX);
    setPointer(point);
    const held = hold.current;
    const element = board.current;
    if (!held || !element) return;
    if (!held.moved) {
      if (Math.abs(event.clientX - held.x) < DRAG_FROM) return;
      held.moved = true;
      setDragging(true);
    }
    element.scrollLeft = (point - held.grip) * element.scrollWidth;
  };
  const release = () => {
    hold.current = null;
    setDragging(false);
  };
  /** Sem arrastar, o clique centraliza a coluna embaixo do ponteiro. */
  const drop = (event: PointerEvent<HTMLDivElement>) => {
    const held = hold.current;
    const element = board.current;
    release();
    if (!held || held.moved || !element) return;
    const target = spans[columnAt(spans, pointAt(event.clientX))];
    if (!target) return;
    const { start, size } = target;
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

  const pointed = pointer === null ? undefined : columns[columnAt(spans, pointer)];

  return (
    <div className="mt-2 flex h-10 shrink-0 items-center gap-3">
      {arrow(-1)}
      {/* Só para o ponteiro: pelo teclado, o quadro rola com as setas ou por estes botões. */}
      <div
        ref={track}
        aria-hidden
        data-slot="board-scrollbar"
        className={cn(
          'relative flex h-10 min-w-0 flex-1 touch-none items-center justify-between select-none',
          dragging ? 'cursor-grabbing' : 'cursor-grab',
        )}
        onPointerDown={press}
        onPointerMove={drag}
        onPointerUp={drop}
        onPointerCancel={release}
        onPointerLeave={() => setPointer(null)}
      >
        {Array.from({ length: ticks }, (_, index) => {
          const point = index / (ticks - 1);
          const stage = columns[columnAt(spans, point)]?.stage;
          const inView = point >= view.start && point <= view.start + view.size;
          return (
            <span
              key={index}
              className={cn(
                'w-1 shrink-0 rounded-full transition-[height,opacity] duration-200 ease-out motion-reduce:transition-none',
                stage && tagDotClass(stage.color),
                !inView && 'opacity-40',
              )}
              style={{
                height: tickHeight(point, view, pointer === null ? null : index - pointer * (ticks - 1)),
              }}
            />
          );
        })}
        {pointer !== null && pointed && (
          <span
            className="pointer-events-none absolute bottom-full z-10 flex max-w-56 -translate-x-1/2 items-center gap-1.5 rounded-full bg-foreground px-3 py-1 text-xs whitespace-nowrap text-background shadow-md"
            // Nas pontas, o rótulo para antes de sair da barra.
            style={{ left: `clamp(5rem, ${pointer * 100}%, 100% - 5rem)` }}
          >
            <span className="inline-flex shrink-0 rounded-full ring-[1.5px] ring-background">
              <TagDot color={pointed.stage.color} />
            </span>
            <span className="truncate font-semibold">{pointed.stage.name}</span>
            <span className="tabular-nums">{pointed.total.toLocaleString('pt-BR')}</span>
          </span>
        )}
      </div>
      {arrow(1)}
    </div>
  );
}
