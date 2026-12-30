import { useEffect, useState } from 'react';
import { Icon, IconButton } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';

/** Degraus do zoom; 1 (100%) é a largura que cabe na tela. */
export const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3];

export const nextZoom = (zoom: number, direction: 1 | -1) =>
  direction > 0
    ? ZOOM_STEPS.find((step) => step > zoom)
    : [...ZOOM_STEPS].reverse().find((step) => step < zoom);

/** Redondos e sem o fundo cinza dos botões só de ícone: a cápsula já é o fundo deles. */
const BUTTON = 'no-fill size-9 shrink-0 rounded-full!';

/**
 * Cápsula flutuante, fixa no centro do rodapé do visualizador (29/12/2026; antes, em pé no canto direito): número da
 * página, página anterior e seguinte, diminuir e aumentar o zoom e, no meio do zoom, a porcentagem, que volta a caber na
 * tela. Quem a usa deixa uma folga no fim da rolagem, para ela não cobrir o fim do arquivo.
 */
export function ViewerControls({
  page,
  zoom,
  onZoom,
  onFit,
  fitLabel = 'Ajustar à largura',
}: {
  page?: { current: number; total: number; go: (page: number) => void };
  zoom: number;
  onZoom: (direction: 1 | -1) => void;
  onFit: () => void;
  fitLabel?: string;
}) {
  const [typed, setTyped] = useState(String(page?.current ?? 1));
  useEffect(() => setTyped(String(page?.current ?? 1)), [page?.current]);
  const submit = () => {
    if (!page) return;
    page.go(Number(typed));
    setTyped(String(page.current));
  };
  // Sombra própria e forte: ela passa por cima de páginas brancas, e as do tema (`shadow-md`) são `none`.
  return (
    <div
      role="group"
      aria-label="Controles do arquivo"
      className="absolute bottom-6 left-1/2 z-10 flex h-12 w-max -translate-x-1/2 items-center gap-0.5 rounded-full bg-popover px-1.5 text-popover-foreground shadow-[0_0_0_1px_rgba(0,0,0,0.1),0_2px_6px_rgba(0,0,0,0.16),0_8px_24px_rgba(0,0,0,0.24)] dark:border dark:border-border"
    >
      {page && (
        <>
          <input
            value={typed}
            type="text"
            inputMode="numeric"
            aria-label="Número da página"
            // Quadrado de 32 px, com o número do mesmo tamanho do total ao lado; só alarga com quatro dígitos ou mais.
            className={cn(
              'ml-1.5 h-8 shrink-0 rounded-[6px] border border-input bg-background p-0 text-center text-sm leading-none font-normal tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring',
              typed.length > 3 ? 'w-12' : 'w-8',
            )}
            onChange={(event) => setTyped(event.target.value.replace(/\D/g, '').slice(0, 5))}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                submit();
              }
            }}
            onBlur={submit}
            onFocus={(event) => event.target.select()}
          />
          <span
            // No celular e no toque, os campos do app usam 16 px (global.css): o total acompanha.
            className="px-1.5 text-sm max-md:text-base pointer-coarse:text-base leading-none font-normal whitespace-nowrap text-foreground tabular-nums"
            title={`${page.total} páginas`}
          >
            / {page.total}
          </span>
          <IconButton
            label="Página anterior"
            size="icon-sm"
            className={BUTTON}
            disabled={page.current <= 1}
            onClick={() => page.go(page.current - 1)}
          >
            <Icon name="angle-up" />
          </IconButton>
          <IconButton
            label="Próxima página"
            size="icon-sm"
            className={BUTTON}
            disabled={page.current >= page.total}
            onClick={() => page.go(page.current + 1)}
          >
            <Icon name="angle-down" />
          </IconButton>
          <span aria-hidden className="mx-1 h-6 w-px shrink-0 bg-border" />
        </>
      )}
      <IconButton
        label="Diminuir o zoom"
        size="icon-sm"
        className={BUTTON}
        disabled={zoom <= ZOOM_STEPS[0]}
        onClick={() => onZoom(-1)}
      >
        <Icon name="minus" />
      </IconButton>
      <button
        type="button"
        className="h-8 w-12 shrink-0 rounded-md text-center text-sm text-muted-foreground tabular-nums outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        title={fitLabel}
        aria-label={`Zoom de ${Math.round(zoom * 100)}%. ${fitLabel}`}
        onClick={onFit}
      >
        {Math.round(zoom * 100)}%
      </button>
      <IconButton
        label="Aumentar o zoom"
        size="icon-sm"
        className={BUTTON}
        disabled={zoom >= ZOOM_STEPS[ZOOM_STEPS.length - 1]}
        onClick={() => onZoom(1)}
      >
        <Icon name="plus" />
      </IconButton>
    </div>
  );
}
