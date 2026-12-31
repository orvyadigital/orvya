import { useEffect, useRef, type CSSProperties } from 'react';
import { ACTIVITY_STATUS_LABEL, type ActivityStatus } from '@orvya/shared';
import {
  Badge,
  Icon,
  RowActionButton,
  RowMenu,
  Skeleton,
  compactRowButtons,
  rowActionsClass,
  type MenuItem,
} from '@orvya/ui';
import { Button as ShadButton } from '@orvya/ui/shadcn/button';
import { Card } from '@orvya/ui/shadcn/card';
import { cn } from '@orvya/ui/lib/utils';
import { ActivityTypeIcon } from '@/components/ActivityTypeIcon';
import { TYPE_COLOR, whenLabel, type Activity } from '@/modules/activities/api';
import { useStages } from '@/modules/crm/api';
import { tagDotClass } from '@/modules/tags/api';
import { TagDot } from '@/modules/tags/TagChips';

const STATUS_COLOR: Record<ActivityStatus, string> = { OPEN: 'gray', DONE: 'green', CANCELED: 'red' };

/**
 * O título numa linha só, com reticências. Com os botões à vista (nas mesmas condições de `rowActionsClass` ou com o menu
 * aberto), ele termina antes deles.
 */
const titleClass =
  'w-full truncate text-sm font-semibold text-foreground ' +
  'group-hover/row:pr-(--actions-w) group-has-focus-visible/row:pr-(--actions-w) group-has-[button[aria-expanded=true]]/row:pr-(--actions-w) ' +
  'max-md:pr-(--actions-w) pointer-coarse:pr-(--actions-w) [@media(hover:none)]:pr-(--actions-w)';

/** Situação num selo claro, com a bolinha na cor dela. */
function StatusPill({ name, color }: { name: string; color: string }) {
  return (
    <Badge className="relative isolate max-w-full gap-1.5 overflow-hidden rounded-full px-2 text-xs text-foreground normal-case outline-0">
      <span className={cn('absolute inset-0 -z-10 opacity-15', tagDotClass(color))} aria-hidden />
      <TagDot color={color} />
      <span className="truncate">{name}</span>
    </Badge>
  );
}

/**
 * As atividades do período em cartões, no painel do "Calendário de conteúdo" (31/12/2026): o clique mostra a atividade na
 * área ao lado; as ações aparecem ao passar o mouse.
 */
export function CalendarContentList({
  items,
  loading,
  selected,
  onSelect,
  onEdit,
  menuOf,
}: {
  items: Activity[];
  loading: boolean;
  selected: string | null;
  onSelect: (id: string) => void;
  /** Ausente quando a pessoa não pode editar a atividade. */
  onEdit: (a: Activity) => (() => void) | undefined;
  menuOf: (a: Activity) => MenuItem[];
}) {
  const list = useRef<HTMLUListElement>(null);
  const { data: stages } = useStages();
  const shown = items.some((a) => a.id === selected);
  // A escolhida fica à vista, sem rolar a página.
  useEffect(() => {
    const box = list.current;
    const card = box?.querySelector<HTMLElement>('[data-selected]');
    if (!box || !card) return;
    if (
      card.offsetTop < box.scrollTop ||
      card.offsetTop + card.offsetHeight > box.scrollTop + box.clientHeight
    )
      box.scrollTop = card.offsetTop - 8;
  }, [selected, shown]);

  if (loading) return <Skeleton height={104} count={5} />;
  if (!items.length)
    return <p className="m-0 px-1 text-sm text-muted-foreground">Nenhuma atividade no período.</p>;
  return (
    <ul
      ref={list}
      aria-label="Atividades"
      // A barra fica sempre à vista, no espaço entre os cartões e a atividade, a 16 px de um e a 22 px da outra.
      className="visible-scrollbar relative m-0 flex max-h-72 list-none flex-col gap-2.5 overflow-y-scroll py-px pr-4 pl-px xl:-mr-5.5 xl:max-h-[calc(100dvh-var(--shell-header-h)-7rem)]"
    >
      {items.map((a) => {
        const current = a.id === selected;
        const edit = onEdit(a);
        const stage =
          stages?.find((s) => s.id === a.stageId) ??
          stages?.find((s) => s.isDefault && s.status === a.status);
        return (
          <li key={a.id} data-selected={current ? '' : undefined} className="shrink-0">
            <Card
              className={cn(
                'group/row relative gap-0 py-0 transition-colors',
                current ? 'bg-primary/5 ring-primary-action dark:ring-primary-action' : 'hover:bg-list-hover',
              )}
            >
              <ShadButton
                variant={null}
                // Sem isto, o botão com texto esconde o ícone do tipo (styles/global.css).
                data-with-icon=""
                aria-current={current || undefined}
                className="h-auto w-full items-start justify-start gap-2.5 rounded-lg p-3 text-left font-normal whitespace-normal"
                onClick={() => onSelect(a.id)}
              >
                <ActivityTypeIcon
                  type={a.type}
                  className="mt-0.5 size-4! shrink-0 text-(--type-color)"
                  style={{ '--type-color': TYPE_COLOR[a.type] } as CSSProperties}
                  aria-hidden
                />
                <span className="flex min-w-0 flex-1 flex-col items-start gap-2">
                  <span
                    className={cn(
                      titleClass,
                      // Um ou dois botões; abaixo de 1024 px, no tamanho de toque.
                      edit
                        ? '[--actions-w:5.5rem] lg:[--actions-w:4.5rem]'
                        : '[--actions-w:3rem] lg:[--actions-w:2.25rem]',
                      a.status === 'DONE' && 'line-through',
                    )}
                  >
                    {a.title}
                  </span>
                  <span className="text-xs text-foreground/85">{whenLabel(a) || 'Sem data'}</span>
                  <span className="flex max-w-full flex-wrap gap-1.5">
                    <StatusPill
                      name={stage?.name ?? ACTIVITY_STATUS_LABEL[a.status]}
                      color={stage?.color ?? STATUS_COLOR[a.status]}
                    />
                    {a.overdue && <StatusPill name="Atrasada" color="red" />}
                  </span>
                </span>
              </ShadButton>
              <div
                className={cn(
                  rowActionsClass,
                  compactRowButtons,
                  'absolute top-1.5 right-1.5 flex items-center gap-1',
                )}
              >
                {edit && (
                  <RowActionButton label={`Editar ${a.title}`} onClick={edit}>
                    <Icon name="edit" />
                  </RowActionButton>
                )}
                <RowMenu label={`Mais ações de ${a.title}`} items={menuOf(a)} />
              </div>
            </Card>
          </li>
        );
      })}
    </ul>
  );
}
