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
    // Guarda a de antes: quando a recusa chega, `message` já é a que está na tela, com a reação nova.
    onMutate: (emoji) => {
      putMessage(qc, conversationId, {
        ...message,
        reactions: { ...message.reactions, out: emoji || undefined },
        reactors: message.reactors && [
          ...(emoji ? [{ emoji, name: 'Você', me: true }] : []),
          ...message.reactors.filter((x) => !x.me),
        ],
      });
      return message;
    },
    onSuccess: (saved) => putMessage(qc, conversationId, saved),
    onError: (e, _emoji, before) => {
      if (before) putMessage(qc, conversationId, before);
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
  current,
  align,
  onClose,
  onPick,
  onMore,
}: {
  anchor: RefObject<HTMLElement | null>;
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
      open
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
          <Icon name="plus" />
        </IconButton>
      </div>
    </Popover>
  );
}

/** Em grupo, quem reagiu e com o quê. A própria reação sai com um clique, como no WhatsApp. */
export function ReactorsList({
  anchor,
  reactors,
  align,
  onClose,
  onRemove,
}: {
  anchor: RefObject<HTMLElement | null>;
  reactors: NonNullable<Message['reactors']>;
  align: 'start' | 'end';
  onClose: () => void;
  onRemove?: () => void;
}) {
  return (
    <Popover anchor={anchor} open onClose={onClose} align={align} label="Reações" className="w-72 p-2">
      <p className="m-0 px-2 py-1 text-xs text-muted-foreground">
        {reactors.length === 1 ? '1 reação' : `${reactors.length} reações`}
      </p>
      <ul className="m-0 max-h-72 list-none overflow-y-auto p-0">
        {reactors.map((x, n) => (
          <li key={n}>
            {x.me && onRemove ? (
              <button
                type="button"
                className="wa-new-row"
                onClick={() => {
                  onClose();
                  onRemove();
                }}
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="wa-new-name">{x.name}</span>
                  <span className="wa-new-detail">Clique para remover</span>
                </span>
                <span className="text-xl">{x.emoji}</span>
              </button>
            ) : (
              <div className="flex min-h-10 items-center gap-2.5 px-2 text-sm">
                <span className="min-w-0 flex-1 truncate">{x.name}</span>
                <span className="text-xl">{x.emoji}</span>
              </div>
            )}
          </li>
        ))}
      </ul>
    </Popover>
  );
}
