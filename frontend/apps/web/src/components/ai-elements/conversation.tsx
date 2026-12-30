'use client';

/*
 * AI Elements › Conversation (registry.ai-sdk.dev/conversation.json), no desenho do Orvya: a área da conversa que
 * acompanha o fim enquanto a resposta chega (use-stick-to-bottom) e para de acompanhar quando a pessoa sobe para ler.
 */
import { useCallback, type ComponentProps } from 'react';
import { StickToBottom, useStickToBottomContext } from 'use-stick-to-bottom';
import { Icon } from '@orvya/ui';
import { Button } from '@orvya/ui/shadcn/button';
import { cn } from '@orvya/ui/lib/utils';

/** O que a conversa expõe por `contextRef` (ex.: `scrollToBottom` ao enviar uma pergunta). */
export type { StickToBottomContext as ConversationContext } from 'use-stick-to-bottom';

export type ConversationProps = ComponentProps<typeof StickToBottom>;

export const Conversation = ({ className, ...props }: ConversationProps) => (
  <StickToBottom
    className={cn('relative flex-1 overflow-y-hidden', className)}
    initial="smooth"
    resize="smooth"
    role="log"
    {...props}
  />
);

export type ConversationContentProps = ComponentProps<typeof StickToBottom.Content>;

export const ConversationContent = ({ className, ...props }: ConversationContentProps) => (
  <StickToBottom.Content className={cn('flex flex-col gap-8 p-4', className)} {...props} />
);

export type ConversationScrollButtonProps = ComponentProps<typeof Button>;

/** Sem `children`, só a seta; com eles (ex.: a seta e "Ir para o fim"), o botão mostra o que vier. */
export const ConversationScrollButton = ({
  className,
  children,
  'aria-label': label = 'Ir para o fim da conversa',
  ...props
}: ConversationScrollButtonProps) => {
  const { isAtBottom, scrollToBottom } = useStickToBottomContext();

  const handleScrollToBottom = useCallback(() => {
    void scrollToBottom();
  }, [scrollToBottom]);

  return (
    !isAtBottom && (
      <Button
        className={cn('absolute bottom-4 left-[50%] translate-x-[-50%] rounded-full', className)}
        onClick={handleScrollToBottom}
        size="icon-sm"
        type="button"
        variant="outline"
        aria-label={label}
        title={label}
        {...props}
      >
        {children ?? <Icon name="arrow-down" className="size-4" />}
      </Button>
    )
  );
};
