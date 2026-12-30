import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Icon, Tooltip } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { reducedMotion } from '@/lib/reducedMotion';

/**
 * Filtros numa linha só. Quando não cabem, uma seta aparece na ponta que tem mais filtros e rola quase uma largura. As
 * setas são só para o mouse: com o Tab, o navegador já traz para a vista o filtro em foco.
 */
export function FilterStrip({
  label,
  selected,
  children,
}: {
  label: string;
  /** Filtro escolhido: ao mudar, a linha rola até ele. */
  selected: string;
  children: ReactNode;
}) {
  const strip = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ before: false, after: false });
  const measure = useCallback(() => {
    const el = strip.current;
    if (!el) return;
    // 1 px de folga: a posição da rolagem pode vir fracionada.
    const before = el.scrollLeft > 1;
    const after = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    setMore((now) => (now.before === before && now.after === after ? now : { before, after }));
  }, []);
  // A cada desenho: um contador ou uma lista nova muda a largura dos filtros.
  useLayoutEffect(measure);
  useLayoutEffect(() => {
    const el = strip.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [measure]);
  useLayoutEffect(() => {
    strip.current
      ?.querySelector('[aria-pressed="true"]')
      ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [selected]);
  const arrow = (side: 'before' | 'after') => (
    <span
      className={cn(
        'pointer-events-none absolute inset-y-0 flex w-14 items-center from-background from-60% to-transparent',
        side === 'before' ? 'left-0 bg-linear-to-r' : 'right-0 justify-end bg-linear-to-l',
      )}
    >
      <Tooltip content={side === 'before' ? 'Filtros anteriores' : 'Mais filtros'}>
        <button
          type="button"
          aria-label={side === 'before' ? 'Filtros anteriores' : 'Mais filtros'}
          tabIndex={-1}
          className="wa-pill pointer-events-auto"
          data-icon-only
          onClick={() =>
            strip.current?.scrollBy({
              left: strip.current.clientWidth * (side === 'before' ? -0.7 : 0.7),
              behavior: reducedMotion() ? 'auto' : 'smooth',
            })
          }
        >
          <Icon name={side === 'before' ? 'angle-left' : 'angle-right'} aria-hidden />
        </button>
      </Tooltip>
    </span>
  );
  return (
    <div className="relative">
      <div
        ref={strip}
        role="group"
        aria-label={label}
        onScroll={measure}
        className="no-scrollbar flex scroll-px-14 gap-2 overflow-x-auto p-0.5"
      >
        {children}
      </div>
      {more.before && arrow('before')}
      {more.after && arrow('after')}
    </div>
  );
}
