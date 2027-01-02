import type { ReactNode } from 'react';
import { DropdownMenuItem } from '@orvya/ui/shadcn/dropdown-menu';
import { PinIcon } from '@/components/PinIcon';

/** Item da lista: a altura, o ícone e o fundo do item do menu lateral. */
export const NAV_ROW_ITEM =
  'min-h-8 min-w-0 flex-1 text-popover-foreground no-underline bg-transparent! py-0';

/**
 * Linha da lista do "Mais": o link e o alfinete num item só, com o fundo na
 * linha inteira (01/01/2027, pedido do dono). O item da linha usa `NAV_ROW_ITEM`.
 */
export function NavMenuRow({
  label,
  onPin,
  children,
}: {
  label: string;
  onPin: () => void;
  children: ReactNode;
}) {
  const action = `Fixar ${label} no menu`;
  return (
    <div className="group/more relative flex min-w-0 items-center rounded-(--menu-option-radius) has-[[data-active=true]]:bg-accent has-[[data-highlighted],[data-state=open]]:bg-(--cw-alpha-2)">
      {children}
      <DropdownMenuItem
        aria-label={action}
        title={action}
        // Só aparece com o mouse ou o foco na linha e, no toque, sempre. Sem fundo
        // próprio: com o mouse em cima, só o ícone clareia.
        className="mr-1 size-(--menu-option-height) shrink-0 justify-center bg-transparent! p-0! opacity-0 group-hover/more:opacity-100 group-has-[[data-highlighted]]/more:opacity-100 data-highlighted:*:opacity-60 pointer-coarse:opacity-100"
        onSelect={(event) => {
          event.preventDefault();
          onPin();
        }}
      >
        <PinIcon pinned={false} className="size-4! text-foreground" />
      </DropdownMenuItem>
    </div>
  );
}
