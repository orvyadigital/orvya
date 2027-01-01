import type { ReactNode } from 'react';
import { cn } from '@orvya/ui/lib/utils';
import { DropdownMenuItem } from '@orvya/ui/shadcn/dropdown-menu';
import { PinIcon } from '@/components/PinIcon';
import type { NavConfigKey } from './navLayout';

/** O que a pessoa fixou entre as partes das Configurações e como fixar ou desafixar. */
export interface NavPins {
  isPinned: (key: NavConfigKey) => boolean;
  toggle: (key: NavConfigKey) => void;
}

/** Item da lista: a altura, o ícone e o fundo do item do menu lateral. */
export const NAV_ROW_ITEM =
  'min-h-8 min-w-0 flex-1 text-popover-foreground no-underline bg-transparent! py-0';

/**
 * Linha das listas que o menu lateral abre (o "Mais" e as Configurações): o link e o alfinete num item só, com o fundo na
 * linha inteira (01/01/2027, pedido do dono). O item da linha usa `NAV_ROW_ITEM`.
 */
export function NavMenuRow({
  label,
  pinned = false,
  onPin,
  beforeArrow = false,
  children,
}: {
  label: string;
  pinned?: boolean;
  /** Fixa ou, já fixado, desafixa. */
  onPin: () => void;
  /** O item abre outra lista ao lado: o alfinete fica antes da seta, por cima dele. */
  beforeArrow?: boolean;
  children: ReactNode;
}) {
  const action = pinned ? `Desafixar ${label} do menu` : `Fixar ${label} no menu`;
  return (
    <div className="group/more relative flex min-w-0 items-center rounded-(--menu-option-radius) has-[[data-active=true]]:bg-accent has-[[data-highlighted],[data-state=open]]:bg-(--cw-alpha-2)">
      {children}
      <DropdownMenuItem
        aria-label={action}
        title={action}
        // Fixado, está sempre à vista; para fixar, só aparece com o mouse ou o foco na linha e, no toque, sempre. Sem fundo
        // próprio: com o mouse em cima, só o ícone clareia.
        className={cn(
          'size-(--menu-option-height) shrink-0 justify-center bg-transparent! p-0! data-highlighted:*:opacity-60',
          !pinned &&
            'opacity-0 group-hover/more:opacity-100 group-has-[[data-highlighted]]/more:opacity-100 pointer-coarse:opacity-100',
          beforeArrow ? 'absolute right-6' : 'mr-1',
        )}
        onSelect={(event) => {
          event.preventDefault();
          onPin();
        }}
      >
        <PinIcon pinned={pinned} className="size-4! text-foreground" />
      </DropdownMenuItem>
    </div>
  );
}
