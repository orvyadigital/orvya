import { useRef } from 'react';

const STEP = 16;

/** Largura ajustável que fica no navegador, entre `min` e `max`; a padrão não ocupa lugar nele. */
export function storedWidth(
  key: string,
  { min, max, standard }: { min: number; max: number; standard: number },
) {
  const clamp = (width: number) => Math.min(max, Math.max(min, Math.round(width)));
  return {
    min,
    max,
    standard,
    clamp,
    read(): number {
      try {
        const saved = Number(localStorage.getItem(key));
        return saved ? clamp(saved) : standard;
      } catch {
        return standard;
      }
    },
    save(width: number) {
      try {
        if (width === standard) localStorage.removeItem(key);
        else localStorage.setItem(key, String(width));
      } catch {
        /* navegação privada */
      }
    },
  };
}

/**
 * A borda inteira de um painel do Orvya IA, sem alça, como a da lista de conversas do WhatsApp: arrastar muda a largura.
 * Setas mudam 16 px; duplo clique volta ao padrão.
 */
export function EdgeResizer({
  store,
  label,
  className,
  width,
  resizing,
  onWidth,
  onResizing,
}: {
  store: ReturnType<typeof storedWidth>;
  label: string;
  className: string;
  width: number;
  /** Marca a própria borda durante o arrasto (`data-resizing`). */
  resizing?: boolean;
  onWidth: (width: number) => void;
  onResizing: (resizing: boolean) => void;
}) {
  const start = useRef<{ x: number; w: number } | null>(null);
  const last = useRef(width);
  last.current = width;
  const finish = () => {
    if (!start.current) return;
    start.current = null;
    onResizing(false);
    store.save(last.current);
  };
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={store.min}
      aria-valuemax={store.max}
      aria-valuenow={width}
      tabIndex={0}
      data-resizing={resizing ? '' : undefined}
      className={className}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { x: e.clientX, w: width };
        onResizing(true);
      }}
      onPointerMove={(e) => {
        if (!start.current) return;
        // Guarda já a largura nova: o soltar pode chegar antes de o painel redesenhar com ela.
        const next = store.clamp(start.current.w + e.clientX - start.current.x);
        last.current = next;
        onWidth(next);
      }}
      onPointerUp={finish}
      onPointerCancel={finish}
      onLostPointerCapture={finish}
      onDoubleClick={() => {
        onWidth(store.standard);
        store.save(store.standard);
      }}
      onKeyDown={(e) => {
        const step = e.key === 'ArrowLeft' ? -STEP : e.key === 'ArrowRight' ? STEP : 0;
        if (!step) return;
        e.preventDefault();
        const next = store.clamp(width + step);
        onWidth(next);
        store.save(next);
      }}
    />
  );
}
