'use client';

import * as React from 'react';
import { cn } from 'cn';
import { Tooltip as TooltipPrimitive } from 'radix-ui';

function TooltipProvider({
  delayDuration = 0,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Provider>) {
  return <TooltipPrimitive.Provider data-slot="tooltip-provider" delayDuration={delayDuration} {...props} />;
}

/**
 * O foco só abre a dica para quem navega pelo teclado (30/12/2026). Fechado o menu ou a janela que o clique abriu, o foco
 * volta sozinho ao botão, e a dica reaparecia com o mouse já longe. O Tab diz que a pessoa está no teclado; o ponteiro,
 * que não está. As demais teclas não contam: quem usa o mouse também digita e fecha janelas com Escape.
 */
let pointerInUse = false;
/** Vale só durante o próprio evento de foco, que o Radix trata na hora. */
let focusFromPointer = false;
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', () => (pointerInUse = true), true);
  document.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Tab' && !event.altKey && !event.ctrlKey && !event.metaKey) pointerInUse = false;
    },
    true,
  );
}

function Tooltip({
  delayDuration = 0,
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Root>) {
  const [openState, setOpenState] = React.useState(defaultOpen);
  return (
    <TooltipPrimitive.Root
      data-slot="tooltip"
      delayDuration={delayDuration}
      open={openProp ?? openState}
      onOpenChange={(next) => {
        if (next && focusFromPointer) return;
        setOpenState(next);
        onOpenChange?.(next);
      }}
      {...props}
    />
  );
}

function TooltipTrigger({
  asChild,
  onFocus,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Trigger>) {
  // No modo asChild, o controle mantém seu próprio slot (button, input, etc.).
  return (
    <TooltipPrimitive.Trigger
      {...(asChild ? {} : { 'data-slot': 'tooltip-trigger' })}
      asChild={asChild}
      onFocus={(event) => {
        onFocus?.(event);
        focusFromPointer = pointerInUse;
        queueMicrotask(() => (focusFromPointer = false));
      }}
      {...props}
    />
  );
}

function TooltipContent({
  className,
  sideOffset = 0,
  children,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Content>) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        data-slot="tooltip-content"
        sideOffset={sideOffset}
        className={cn(
          // Nas dicas laterais, os dois cantos do lado da seta ficam com 4 px: com os 12 px do rounded-lg, uma dica de uma linha
          // (28 px) só tinha 4 px de lateral reta, e a base de 16 px da seta ficava solta na curva.
          'data-[side=left]:rounded-r-xs data-[side=right]:rounded-l-xs',
          'z-50 inline-flex w-fit max-w-xs origin-(--radix-tooltip-content-transform-origin) items-center gap-1.5 rounded-control-md bg-tooltip px-3 py-1.5 text-xs font-normal text-background has-data-[slot=kbd]:pr-1.5 **:data-[slot=kbd]:relative **:data-[slot=kbd]:isolate **:data-[slot=kbd]:z-50 **:data-[slot=kbd]:rounded-sm animate-none transition-none',
          className,
        )}
        {...props}
      >
        {children}
        <TooltipPrimitive.Arrow width={16} height={8} className="z-50 fill-tooltip" />
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  );
}

export { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger };
