import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ViewerControls, nextZoom } from './ViewerControls';

/** Respiro dos lados (24 + 24) e, na vertical, também a faixa da cápsula de zoom (24 em cima, 96 embaixo). */
const SIDE_PADDING = 48;
const VERTICAL_PADDING = 120;

/** Imagem inteira na tela, com a mesma cápsula de zoom do PDF e do Word; 100% é a imagem inteira. */
export function ImageDocument({ blob, label, onFailed }: { blob: Blob; label: string; onFailed: () => void }) {
  const url = useMemo(() => URL.createObjectURL(blob), [blob]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  const view = useRef<HTMLDivElement>(null);
  const [natural, setNatural] = useState<{ width: number; height: number } | null>(null);
  const [fit, setFit] = useState(0);
  const [zoom, setZoom] = useState(1);
  // Ao mudar o zoom, o centro da tela continua no mesmo ponto da imagem.
  const center = useRef<{ x: number; y: number } | null>(null);

  // Largura da imagem inteira na tela, sem passar do tamanho dela, acompanhando o tamanho da janela.
  useLayoutEffect(() => {
    const el = view.current;
    if (!el || !natural) return;
    const measure = () => {
      const across = (el.offsetWidth - SIDE_PADDING) / natural.width;
      const down = (el.offsetHeight - VERTICAL_PADDING) / natural.height;
      setFit(natural.width * Math.max(Math.min(across, down, 1), 0.01));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [natural]);

  const changeZoom = (next: number | undefined) => {
    const el = view.current;
    if (!next || !el) return;
    center.current = {
      x: (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth,
      y: (el.scrollTop + el.clientHeight / 2) / el.scrollHeight,
    };
    setZoom(next);
  };
  useLayoutEffect(() => {
    const el = view.current;
    const at = center.current;
    center.current = null;
    if (!el || !at) return;
    el.scrollLeft = at.x * el.scrollWidth - el.clientWidth / 2;
    el.scrollTop = at.y * el.scrollHeight - el.clientHeight / 2;
  }, [zoom]);

  return (
    <div className="relative size-full">
      <div
        ref={view}
        className="absolute inset-0 overflow-auto outline-none"
        tabIndex={0}
        role="region"
        aria-label={label}
      >
        <div className="flex min-h-full w-max min-w-full px-6 pt-6 pb-24">
          <img
            src={url}
            alt={label}
            className={fit ? 'm-auto block max-w-none shrink-0 shadow-sm' : 'invisible absolute max-h-full max-w-full'}
            style={fit ? { width: fit * zoom } : undefined}
            onLoad={(event) => {
              const { naturalWidth, naturalHeight, clientWidth, clientHeight } = event.currentTarget;
              // SVG sem medidas próprias: vale o tamanho com que o navegador o mostrou.
              setNatural({
                width: naturalWidth || clientWidth || 300,
                height: naturalHeight || clientHeight || 150,
              });
            }}
            onError={onFailed}
          />
        </div>
      </div>
      {fit > 0 && (
        <ViewerControls
          zoom={zoom}
          onZoom={(direction) => changeZoom(nextZoom(zoom, direction))}
          onFit={() => changeZoom(1)}
          fitLabel="Ajustar à tela"
        />
      )}
    </div>
  );
}
