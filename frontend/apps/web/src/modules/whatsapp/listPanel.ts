import { cn } from '@orvya/ui/lib/utils';

/** Lista que abre sobre a caixa da conversa: a mesma nas respostas rápidas e nos modelos. */
export const LIST_PANEL =
  'absolute bottom-full z-30 mb-2 overflow-hidden rounded-2xl border border-border bg-popover text-popover-foreground shadow-md';
export const LIST_OPTIONS = 'm-0 max-h-[min(20rem,42dvh)] list-none overflow-y-auto p-2';
/** Os botões ficam sem fundo até o mouse chegar (styles/whatsapp-buttons.css). */
export const LIST_FOOT = 'wa-list-foot flex flex-wrap items-center gap-1 border-t border-border p-2';
/** A linha inteira, com o que houver à direita (o editar): um fundo só, cinza-claro, na opção sob o ponteiro ou o teclado. */
export const optionClass = (active: boolean) =>
  cn('flex min-h-(--menu-option-height) min-w-0 cursor-pointer items-center gap-3 rounded-(--menu-option-radius) px-3 py-2', active && 'bg-action-hover');
