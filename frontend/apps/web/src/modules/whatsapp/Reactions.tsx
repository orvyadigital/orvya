import { useRef, type RefObject } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Icon, IconButton, Popover, useToast } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { api, errorMessage } from '@/lib/api';
import { putMessage, type Message } from './api';

/** As seis da barra do WhatsApp; o + abre a lista completa. */
const QUICK: [string, string][] = [
  ['👍', 'Joinha'],
  ['❤️', 'Coração'],
  ['😂', 'Rindo'],
  ['😮', 'Surpresa'],
  ['😢', 'Triste'],
  ['🙏', 'Obrigado'],
];

/** Reage, troca ou tira (o mesmo emoji de novo): a tela muda na hora e volta atrás se a Meta recusar. */
export function useReaction(message: Message, conversationId: string) {
  const qc = useQueryClient();
  const toast = useToast();
  const react = useMutation({
    mutationFn: (emoji: string) => api.post<Message>(`/whatsapp/messages/${message.id}/reaction`, { emoji }),
    onMutate: (emoji) =>
      putMessage(qc, conversationId, {
        ...message,
        reactions: { ...message.reactions, out: emoji || undefined },
      }),
    onSuccess: (saved) => putMessage(qc, conversationId, saved),
    onError: (e) => {
      putMessage(qc, conversationId, message);
      toast.error(errorMessage(e));
    },
  });
  return (emoji: string) => {
    if (!react.isPending) react.mutate(emoji === message.reactions.out ? '' : emoji);
  };
}

/** Barra de reações, ao lado do balão: compacta com o mouse; no toque, os botões têm o tamanho do dedo. */
export function ReactionBar({
  anchor,
  open,
  current,
  align,
  onClose,
  onPick,
  onMore,
}: {
  anchor: RefObject<HTMLElement | null>;
  open: boolean;
  /** Reação atual do escritório: fica marcada, e escolhê-la de novo a tira. */
  current: string | undefined;
  align: 'start' | 'end';
  onClose: () => void;
  onPick: (emoji: string) => void;
  onMore: () => void;
}) {
  const first = useRef<HTMLButtonElement>(null);
  return (
    <Popover
      anchor={anchor}
      open={open}
      onClose={onClose}
      align={align}
      initialFocus={first}
      label="Reagir"
      className="min-w-0 p-0.5"
    >
      <div role="group" aria-label="Reações" className="flex items-center">
        {(current && !QUICK.some(([emoji]) => emoji === current)
          ? [...QUICK, [current, 'Reação atual'] as [string, string]]
          : QUICK
        ).map(([emoji, name], n) => (
          <IconButton
            key={emoji}
            ref={n === 0 ? first : undefined}
            label={emoji === current ? `Tirar a reação ${name}` : name}
            // Sem a dica: o foco já entra na primeira, e ela abriria junto com a barra.
            title={undefined}
            size="icon-xs"
            aria-pressed={emoji === current}
            className={cn(
              'no-fill size-8 text-lg! pointer-coarse:size-10 pointer-coarse:text-2xl!',
              emoji === current && 'bg-accent',
            )}
            onClick={() => onPick(emoji)}
          >
            {emoji}
          </IconButton>
        ))}
        <IconButton
          label="Mais emojis"
          size="icon-xs"
          className="mx-0.5 size-6 pointer-coarse:size-8"
          onClick={onMore}
        >
          <Icon name="plus" className="size-3.5!" />
        </IconButton>
      </div>
    </Popover>
  );
}
