import * as React from 'react';
import { cn } from 'cn';
import { FloatingPanel } from './floating-panel';
import { Popover as PopoverPrimitive } from 'radix-ui';

function Popover({ ...props }: React.ComponentProps<typeof PopoverPrimitive.Root>) {
  return <PopoverPrimitive.Root data-slot="popover" {...props} />;
}

type FieldAnchor = React.RefObject<HTMLElement | null>;
type ContentProps = React.ComponentProps<typeof PopoverPrimitive.Content>;

/** Painel aberto a partir de um campo (lista, calendário): a 4 px dele, com o raio nos quatro cantos. */
function FieldPanelContent({
  fieldAnchor: _fieldAnchor,
  ...props
}: ContentProps & { fieldAnchor: FieldAnchor }) {
  return <PopoverPrimitive.Content {...props} data-field-panel="" />;
}

function PopoverContent({
  className,
  align = 'center',
  sideOffset,
  fieldAnchor,
  portalContainer,
  ...props
}: ContentProps & { portalContainer?: HTMLElement | null; fieldAnchor?: FieldAnchor }) {
  const contentProps = {
    'data-slot': 'popover-content',
    align,
    sideOffset: sideOffset ?? 4,
    ...props,
  };
  return (
    <PopoverPrimitive.Portal container={portalContainer}>
      <FloatingPanel
        className={cn(
          'z-50 flex w-72 origin-(--radix-popover-content-transform-origin) flex-col gap-4 p-3 text-sm outline-hidden',
          className,
        )}
      >
        {fieldAnchor ? (
          <FieldPanelContent {...contentProps} fieldAnchor={fieldAnchor} />
        ) : (
          <PopoverPrimitive.Content {...contentProps} />
        )}
      </FloatingPanel>
    </PopoverPrimitive.Portal>
  );
}

function PopoverAnchor({ ...props }: React.ComponentProps<typeof PopoverPrimitive.Anchor>) {
  return <PopoverPrimitive.Anchor data-slot="popover-anchor" {...props} />;
}

export { Popover, PopoverAnchor, PopoverContent };
