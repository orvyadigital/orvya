import {
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type PointerEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { IconSetProvider } from '@orvya/ui';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@orvya/ui/shadcn/dropdown-menu';

/** Passar depressa pelo item não abre a lista, e há tempo de levar o mouse do item até ela. */
const OPEN_DELAY = 80;
const CLOSE_DELAY = 180;

/**
 * Lista suspensa que abre ao lado quando o mouse passa pelo item, sem clique (29/12/2026, pedido do dono): os grupos do
 * menu lateral e o "Mais". No toque, que não tem hover, abre no toque; no teclado, com Enter, espaço ou seta.
 */
export function HoverMenu({
  trigger,
  children,
  side = 'right',
  align = 'start',
  className,
}: {
  trigger: ReactElement;
  children: ReactNode;
  className?: string;
} & Pick<ComponentProps<typeof DropdownMenuContent>, 'side' | 'align'>) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const timer = useRef<number | undefined>(undefined);
  /** Aberta pelo mouse: onde estava o foco, que a lista não toma de quem está escrevendo. */
  const focused = useRef<Element | null>(null);
  const byMouse = useRef(false);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const later = (next: boolean) => (event: PointerEvent) => {
    if (event.pointerType !== 'mouse') return;
    window.clearTimeout(timer.current);
    if (next === open) return;
    timer.current = window.setTimeout(
      () => {
        if (next) {
          byMouse.current = true;
          focused.current = document.activeElement;
        }
        setOpen(next);
      },
      next ? OPEN_DELAY : CLOSE_DELAY,
    );
  };
  // Existe no menu do Radix, mas fica fora dos tipos dele.
  const openFocus = {
    onOpenAutoFocus: (event: Event) => {
      if (byMouse.current) event.preventDefault();
    },
  };
  return (
    <DropdownMenu
      open={open}
      onOpenChange={(next) => {
        window.clearTimeout(timer.current);
        if (next) byMouse.current = false;
        setOpen(next);
      }}
    >
      <DropdownMenuTrigger
        ref={button}
        asChild
        onPointerEnter={later(true)}
        onPointerLeave={later(false)}
        onPointerDown={(event) => {
          // O clique do mouse não abre nem fecha.
          if (event.pointerType === 'mouse') event.preventDefault();
        }}
      >
        {trigger}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        {...openFocus}
        side={side}
        align={align}
        className={className}
        onPointerEnter={later(true)}
        onPointerLeave={later(false)}
        onInteractOutside={(event) => {
          if (button.current?.contains(event.target as Node)) event.preventDefault();
        }}
        onCloseAutoFocus={(event) => {
          if (!byMouse.current) return;
          event.preventDefault();
          const back = focused.current;
          if (document.activeElement === document.body && back instanceof HTMLElement && back.isConnected)
            back.focus({ preventScroll: true });
        }}
      >
        {/* Os itens que o "Mais" recolhe mantêm o desenho do menu lateral, e não o das demais listas suspensas. */}
        <IconSetProvider value={null}>
          {/* Um vão entre os itens: o fundo do atual não encosta no do que está sob o mouse. */}
          <div data-nav-menu="" className="flex flex-col gap-0.5">
            {children}
          </div>
        </IconSetProvider>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
