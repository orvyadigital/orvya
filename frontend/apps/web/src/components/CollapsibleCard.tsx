import type { ReactNode } from 'react';
import { Icon } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@orvya/ui/shadcn/collapsible';
import { useStoredFlag } from '@/lib/storedFlag';

/**
 * Cartão das colunas laterais de uma ficha: a seta e o título recolhem o conteúdo, e a ação fica à direita. O estado é
 * lembrado neste navegador, o mesmo para todas as fichas.
 */
export function CollapsibleCard({
  title,
  storageKey,
  count,
  action,
  defaultOpen = true,
  children,
}: {
  title: string;
  storageKey: string;
  /** Quantidade ao lado do título; zero não aparece. */
  count?: number;
  action?: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useStoredFlag(`orvya:card:${storageKey}`, defaultOpen);
  return (
    <Collapsible asChild open={open} onOpenChange={setOpen}>
      <section
        aria-label={title}
        className="min-w-0 sa-block rounded-lg border border-border bg-card p-4 text-card-foreground"
      >
        <header className="flex min-w-0 items-center justify-between gap-2">
          <h2 className="m-0 min-w-0 text-sm font-semibold">
            <CollapsibleTrigger className="flex max-w-full min-w-0 cursor-pointer items-center gap-2 text-left text-foreground">
              <Icon
                name="angle-down"
                size="xs"
                className={cn(
                  'shrink-0 transition-transform duration-200 ease-out motion-reduce:transition-none',
                  !open && '-rotate-90',
                )}
              />
              <span className="truncate">{title}</span>
              {!!count && <span className="font-normal text-muted-foreground tabular-nums">{count}</span>}
            </CollapsibleTrigger>
          </h2>
          {action && <div className="flex shrink-0 items-center gap-1">{action}</div>}
        </header>
        <CollapsibleContent keepMounted className="pt-3">
          {children}
        </CollapsibleContent>
      </section>
    </Collapsible>
  );
}
