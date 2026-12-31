import { useEffect, useRef, useState, type PointerEvent, type RefObject } from 'react';
import { CircleIconButton, Icon } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { reducedMotion } from '@/lib/reducedMotion';

/** Quanto do quadro está à vista e quanto dele já passou, de 0 a 1. */
interface Position {
  visible: number;
  progress: number;
}

function read(board: HTMLElement): Position | null {
  const hidden = board.scrollWidth - board.clientWidth;
  if (hidden <= 1) return null;
  return {
    visible: board.clientWidth / board.scrollWidth,
    progress: Math.min(1, Math.max(0, board.scrollLeft / hidden)),
  };
}

/**
 * Barra de rolagem do quadro (31/12/2026, pedido do dono), só do Kanban: uma cápsula só, com a parte que se arrasta em
 * cinza-escuro e, nas pontas, as setas que andam uma coluna. Fica sempre à vista e só some quando todas as colunas cabem na
 * tela. O quadro continua rolando pelo toque, pela roda do mouse e pelo teclado; a barra do navegador fica escondida nele.
 */
export function BoardScrollbar({
  board,
  columns,
}: {
  board: RefObject<HTMLElement | null>;
  columns: number;
}) {
  const [position, setPosition] = useState<Position | null>(null);
  const [dragging, setDragging] = useState(false);
  const track = useRef<HTMLDivElement>(null);
  const thumb = useRef<HTMLDivElement>(null);
  /** Onde a parte que se arrasta foi pega, a partir da ponta esquerda dela. */
  const grip = useRef(0);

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
  }, [board, columns]);

  if (!position) return null;

  const step = (direction: 1 | -1) => {
    const element = board.current;
    if (!element) return;
    const starts = [...element.children].map((column) => (column as HTMLElement).offsetLeft);
    const left =
      direction === 1
        ? starts.find((start) => start > element.scrollLeft + 1)
        : starts.filter((start) => start < element.scrollLeft - 1).at(-1);
    element.scrollTo({
      left: left ?? (direction === 1 ? element.scrollWidth : 0),
      behavior: reducedMotion() ? 'auto' : 'smooth',
    });
  };

  const follow = (clientX: number) => {
    const element = board.current;
    if (!element || !track.current || !thumb.current) return;
    const rail = track.current.getBoundingClientRect();
    const room = rail.width - thumb.current.getBoundingClientRect().width;
    if (room <= 0) return;
    const progress = Math.min(1, Math.max(0, (clientX - rail.left - grip.current) / room));
    element.scrollLeft = progress * (element.scrollWidth - element.clientWidth);
  };
  const press = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !thumb.current) return;
    event.preventDefault();
    const box = thumb.current.getBoundingClientRect();
    const held = event.clientX >= box.left && event.clientX <= box.right;
    // Fora dela, no trilho: ela vem para o ponteiro, e o arraste segue dali.
    grip.current = held ? event.clientX - box.left : box.width / 2;
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
    follow(event.clientX);
  };
  const release = () => setDragging(false);

  const width = `max(3rem, ${position.visible * 100}%)`;
  const arrow = (direction: 1 | -1) => {
    const end = direction === 1 ? position.progress >= 0.999 : position.progress <= 0.001;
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
    <div className="mt-3 flex shrink-0 items-center gap-1 rounded-full bg-muted">
      {arrow(-1)}
      {/* A parte que se arrasta tem 8 px, e a área que recebe o ponteiro, 28. Pelo teclado, o quadro rola com as setas ou por estes botões. */}
      <div
        ref={track}
        aria-hidden
        data-slot="board-scrollbar"
        className="group/track relative flex h-7 min-w-0 flex-1 cursor-pointer touch-none items-center select-none"
        onPointerDown={press}
        onPointerMove={(event) => dragging && follow(event.clientX)}
        onPointerUp={release}
        onPointerCancel={release}
        onLostPointerCapture={release}
      >
        <div
          ref={thumb}
          className={cn(
            'absolute h-2 rounded-full bg-foreground/80 transition-[height]',
            // Engrossa um pouco com o ponteiro na barra e durante o arraste.
            dragging ? 'h-3' : 'group-hover/track:h-3',
          )}
          style={{ width, left: `calc((100% - ${width}) * ${position.progress})` }}
        />
      </div>
      {arrow(1)}
    </div>
  );
}
