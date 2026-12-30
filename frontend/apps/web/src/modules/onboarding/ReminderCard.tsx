import type { ReactNode } from 'react';
import { Icon, Tooltip, type IconName } from '@orvya/ui';
import { useSidebar } from '@orvya/ui/shadcn/sidebar';
import { cn } from '@orvya/ui/lib/utils';
import { CARD_ACTION, CARD_IMAGE, DeckCard } from '@/layouts/DeckCard';
import type { DeckSpot } from '@/layouts/noticeDeck';

/** Lugar do lembrete na pilha do fim do menu; sem `onDismiss`, o próprio lembrete se esconde ao dispensar. */
export interface ReminderProps {
  spot?: DeckSpot;
  leaving?: boolean;
  onFront?: (keyboard: boolean) => void;
  onDismiss?: () => void;
}

/** Desenho dos lembretes do fim do menu (OAB e celular): o card da pilha e, no menu recuado, o ícone com a dica. */
export function ReminderCard({
  slot,
  compactSlot,
  title,
  description,
  hint,
  actionLabel,
  art,
  icon,
  onOpen,
  onDismiss,
  ...deck
}: ReminderProps & {
  slot: string;
  compactSlot: string;
  title: string;
  description: string;
  /** Dica do ícone no menu recuado. */
  hint: string;
  actionLabel: string;
  art: ReactNode;
  icon: IconName;
  onOpen: () => void;
  onDismiss: () => void;
}) {
  const { isMobile, setOpenMobile } = useSidebar();
  const open = () => {
    // No celular o menu é uma gaveta: fecha antes, para o modal aparecer sozinho na tela.
    if (isMobile) setOpenMobile(false);
    onOpen();
  };
  return (
    <>
      <DeckCard
        slot={slot}
        {...deck}
        title={title}
        description={description}
        // A imagem abre o modal, como a ação do rodapé (atalho do mouse, fora do teclado e dos leitores de tela).
        media={
          <button
            type="button"
            className={cn(CARD_IMAGE, 'cursor-pointer')}
            tabIndex={-1}
            aria-hidden
            onClick={open}
          >
            {art}
          </button>
        }
        action={
          <button type="button" className={CARD_ACTION} onClick={open}>
            {actionLabel}
          </button>
        }
        dismiss={{ onClick: onDismiss }}
      />
      <Tooltip side="right" content={hint}>
        {/* O foco do teclado é a linha com o anel claro do design system (styles/global.css), como nos demais controles. */}
        <button
          type="button"
          data-slot={compactSlot}
          onClick={open}
          className="relative mx-auto mt-2 mb-1 hidden size-8 shrink-0 items-center justify-center rounded-sm border bg-card text-primary-text shadow-sm hover:bg-accent group-data-[collapsible=icon]:flex"
        >
          <Icon name={icon} size="lg" />
          <span className="sr-only">{title}</span>
        </button>
      </Tooltip>
    </>
  );
}
